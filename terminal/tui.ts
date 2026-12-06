import { get, isList, isObject, keysOf, same } from '../src/json.ts';
import { argumentsOf, linkLabel } from '../src/presenter.ts';
import type { Json, JsonGroup, Path } from '../src/types.ts';
import type { SessionApp } from './session.ts';
import { valueOf } from './text.ts';

type Control = { path: Path; node: JsonGroup; label: string; indent: string; fields: Field[] };
type Row = { text: string; control?: Control };
type Field = { name: string; label: string; schema: JsonGroup; required: boolean; choices: readonly Json[]; text: string };
type Edit = { field: Field; before: string; cursor: number; replace: boolean };
export type TuiKey = { name: string; text?: string; shift?: boolean };

const clean = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
const display = (value: Json): string => typeof value === 'string' ? value : JSON.stringify(value);
const id = (control?: Control) => JSON.stringify(control?.path);

/** Keep the scene's reading order and attach a row action to its stable row ID. */
function rowsOf(tree: JsonGroup, fieldsFor: (node: JsonGroup, path: Path) => Field[]): Row[] {
  const rows: Row[] = [];
  function visit(node: Json, path: Path, label: string, depth: number): void {
    const pad = '  '.repeat(depth);
    if (isObject(node) && (node.$ === 'action' || node.$ === 'link' && typeof node.to === 'string')) {
      const title = typeof node.title === 'string' ? node.title : linkLabel(label);
      const text = node.$ === 'link' ? '→ ' + title : '[ ' + title + ' ]';
      const off = typeof node.off === 'string';
      if (off) rows.push({ text: pad + text + '  ' + node.off });
      else rows.push({ text, control: { node, path, label: title, indent: pad, fields: fieldsFor(node, path) } });
    } else if (isList(node) || isObject(node)) {
      if (label) rows.push({ text: pad + label });
      if (isList(node)) node.forEach((item, index) => {
        const step = isObject(item) && typeof item.id === 'string' ? item.id : index;
        visit(item, [...path, step], String(step), depth + 1);
      });
      else for (const key of keysOf(node)) visit(get(node, key)!, [...path, key], key, depth + Number(!!label));
    } else rows.push({ text: pad + label + '  ' + display(node) });
  }
  visit(tree, [], '', 0);
  return rows;
}

function fieldsOf(action: JsonGroup): Field[] {
  return argumentsOf(action.input).map(({ name, schema, required }) => {
    const alternatives = schema.oneOf ?? schema.anyOf;
    const choices = isList(schema.enum) ? schema.enum : isList(alternatives) && alternatives.every(x => isObject(x) && x.const !== undefined)
      ? alternatives.map(x => (x as JsonGroup).const!) : schema.type === 'boolean' ? [false, true] : [];
    const initial = schema.default !== undefined ? schema.default : required ? choices[0] : undefined;
    return { name, label: typeof schema.title === 'string' ? schema.title : linkLabel(name), schema, required, choices,
      text: initial === undefined ? '' : display(initial) };
  });
}

/** One keyboard presenter for a native terminal and the showcase. Each key is handled against the displayed scene. */
export class Tui<Context> {
  private rows: Row[] = [];
  private selected: Control | undefined;
  // A negative column selects the button at the end of a control row.
  private column = -1;
  private edit: Edit | undefined;
  private confirming = false;
  private help = false;
  private readonly drafts = new Map<string, { schema: Json; fields: Field[] }>();
  private repeating: { control: Control; remaining: number } | undefined;
  private location: string | undefined;
  private readonly history: string[] = [];
  private stop: (() => void) | undefined;
  private generation = 0;
  private busy = false;
  private message = '';
  private version: string | undefined;
  private offset = 0;
  private follow = true;
  private pageSize = 12;
  running = true;
  address = '';
  private readonly app: SessionApp<Context>;
  private readonly context: Context;
  private readonly redraw: () => void;

  constructor(app: SessionApp<Context>, context: Context, redraw: () => void) {
    this.app = app;
    this.context = context;
    this.redraw = redraw;
  }

  get editing(): boolean { return !!this.edit || this.location !== undefined; }

  /** The browser hands Tab back to the page at either edge of the controls. */
  canTab(back: boolean): boolean {
    if (!this.selected || this.help || this.confirming || this.location !== undefined) return false;
    const controls = this.controls();
    const column = this.column < 0 ? this.selected.fields.length : this.column;
    return back ? column > 0 || this.selected !== controls[0]
      : column < this.selected.fields.length || this.selected !== controls[controls.length - 1];
  }

  /** Leaving the browser preview commits the visible edit in place. */
  blur(): void {
    if (this.edit) { this.edit = undefined; this.redraw(); }
  }

  private fieldsFor(node: JsonGroup, path: Path): Field[] {
    if (!isObject(node.input)) return [];
    const key = JSON.stringify([this.address, path]);
    const saved = this.drafts.get(key);
    if (saved && same(saved.schema, node.input)) return saved.fields;
    const fields = fieldsOf(node);
    this.drafts.set(key, { schema: node.input, fields });
    return fields;
  }

  report(message: string): void {
    if (!this.running) return;
    this.message = message;
    this.redraw();
  }

  async open(address: string, remember = false): Promise<void> {
    if (!this.running) return;
    const generation = ++this.generation;
    this.stop?.();
    this.stop = undefined;
    if (remember && this.address !== address && this.address) this.history.push(this.address);
    this.address = address;
    this.rows = []; this.selected = undefined; this.column = -1; this.edit = undefined;
    this.confirming = false; this.help = false; this.version = undefined;
    this.location = undefined; this.message = ''; this.offset = 0; this.follow = true;
    let moved: string | undefined;
    let watching = false;
    const stop = await this.app.watch(this.context, { address }, answer => {
      if (generation !== this.generation) return;
      if ('moved' in answer) {
        if (watching && answer.moved !== address) void this.open(answer.moved).catch(error => this.report(String(error)));
        else moved = answer.moved;
        return;
      }
      if ('tree' in answer) {
        this.version = answer.version;
        const previous = this.selected;
        this.rows = rowsOf(answer.tree, (node, path) => this.fieldsFor(node, path));
        const controls = this.controls();
        const current = controls.find(item => id(item) === id(previous));
        if (!current || !previous || !same(previous.node, current.node)) {
          if (this.edit || this.confirming) this.message = 'This action changed. Choose it again.';
          this.edit = undefined;
          this.confirming = false;
          this.column = -1;
        }
        this.selected = current ?? controls[0];
      } else if ('sentence' in answer) {
        this.rows = []; this.edit = undefined; this.confirming = false; this.selected = undefined; this.message = answer.sentence;
      }
      this.redraw();
    });
    if (generation !== this.generation) { stop(); return; }
    this.stop = stop;
    watching = true;
    if (moved && moved !== address) await this.open(moved);
  }

  close(): void {
    this.running = false; this.generation++; this.stop?.(); this.stop = undefined;
    this.redraw();
  }

  private controls(): Control[] { return this.rows.flatMap(row => row.control ? [row.control] : []); }

  private moveRow(delta: number): void {
    const controls = this.controls();
    if (!this.selected || !controls.length) return;
    const index = (controls.indexOf(this.selected) + delta + controls.length) % controls.length;
    this.selected = controls[index]!;
    this.column = this.selected.fields.length ? 0 : -1;
  }

  private moveAcross(delta: number, tab: boolean): void {
    const row = this.selected;
    if (!row) return;
    const next = (this.column < 0 ? row.fields.length : this.column) + delta;
    if (next >= 0 && next <= row.fields.length) {
      this.column = next === row.fields.length ? -1 : next;
    } else if (tab) {
      this.moveRow(delta);
      if (delta < 0) this.column = -1;
    }
  }

  private async submit(control: Control): Promise<boolean> {
    const input = Object.fromEntries(control.fields.filter(f => f.text !== '').map(f => {
      const choice = f.choices.find(item => display(item) === f.text);
      if (choice !== undefined) return [f.name, choice];
      if (f.schema.type === 'object' || f.schema.type === 'array') {
        try { return [f.name, JSON.parse(f.text)]; } catch { /* Let the protocol validate the entered value. */ }
      }
      return [f.name, valueOf(f.schema, f.text)];
    }));
    const generation = this.generation;
    const answer = await this.app.act(this.context, { address: this.address, path: control.path, input,
      ...(this.version === undefined ? {} : { at: this.version }) });
    if (!this.running || this.generation !== generation) return false;
    if (!answer.taken) {
      this.message = answer.sentence;
      const index = control.fields.findIndex(f => answer.issues && Object.prototype.hasOwnProperty.call(answer.issues, f.name));
      if (index >= 0 && id(this.selected) === id(control)) {
        this.column = index;
        const field = control.fields[index]!;
        this.message = field.label + ': ' + answer.issues![field.name];
      }
      return false;
    }
    this.message = answer.value === undefined ? control.label + ' completed.' : display(answer.value);
    if (answer.moved) { await this.open(answer.moved, true); return false; }
    return true;
  }

  private activate(control: Control): void | Promise<void> {
    if (control.node.$ === 'link' && typeof control.node.to === 'string') return this.open(control.node.to, true);
    const field = control.fields[this.column];
    if (field) {
      this.edit = { field, before: field.text, cursor: Array.from(field.text).length, replace: true };
      return;
    }
    if (control.node.effect === 'destroy') {
      this.confirming = true;
      return;
    }
    return this.pressButton(control);
  }

  private async pressButton(control: Control): Promise<void> {
    // Rapid presses on the same button run in order, each against the version returned by the previous act.
    const presses = this.repeating = { control, remaining: 1 };
    while (presses.remaining > 0 && this.selected && id(this.selected) === id(control) && same(this.selected.node, control.node)) {
      presses.remaining--;
      if (!await this.submit(control)) break;
    }
  }

  private editKey(edit: Edit, key: TuiKey): void {
    const field = edit.field;
    if (key.name === 'escape') {
      field.text = edit.before;
      this.edit = undefined;
      return;
    }
    if (key.name === 'tab' || key.name === 'enter') {
      this.edit = undefined;
      this.moveAcross(key.shift ? -1 : 1, true);
      return;
    }
    if (field.choices.length) {
      if (key.name === 'left' || key.name === 'right' || key.text === ' ') {
        const choices = [...(field.required ? [] : ['']), ...field.choices.map(display)];
        const i = choices.indexOf(field.text) + (key.name === 'left' ? -1 : 1);
        field.text = choices[(i + choices.length) % choices.length]!;
      }
      return;
    }
    const chars = Array.from(field.text);
    if (key.name === 'left') edit.cursor = Math.max(0, edit.cursor - 1);
    else if (key.name === 'right') edit.cursor = Math.min(chars.length, edit.cursor + 1);
    else if (key.name === 'home') edit.cursor = 0;
    else if (key.name === 'end') edit.cursor = chars.length;
    else if (key.name === 'backspace' && edit.cursor) chars.splice(--edit.cursor, 1);
    else if (key.name === 'delete') chars.splice(edit.cursor, 1);
    else if (key.text) {
      if (edit.replace) { chars.length = 0; edit.cursor = 0; }
      const typed = Array.from(clean(key.text));
      chars.splice(edit.cursor, 0, ...typed);
      edit.cursor += typed.length;
    } else return;
    field.text = chars.join('');
    edit.replace = false;
  }

  async key(key: TuiKey): Promise<void> {
    if (!this.running) return;
    if (this.busy) {
      if (key.name === 'enter' && this.repeating && id(this.selected) === id(this.repeating.control)) this.repeating.remaining++;
      return;
    }
    this.busy = true;
    try {
      this.follow = true;
      if (this.location !== undefined) {
        if (key.name === 'enter' && this.location.startsWith('/')) await this.open(this.location, true);
        else if (key.name === 'escape') this.location = undefined;
        else if (key.name === 'backspace') this.location = Array.from(this.location).slice(0, -1).join('');
        else if (key.text) this.location += clean(key.text);
      } else if (this.edit) {
        this.editKey(this.edit, key);
      } else if (key.text === 'H' || (this.help && key.name === 'escape')) {
        this.help = !this.help;
        this.offset = 0;
      } else if (key.name === 'pageup' || key.name === 'pagedown') {
        this.follow = false;
        this.offset += this.pageSize * (key.name === 'pageup' ? -1 : 1);
      } else if (this.help) {
        return;
      } else if (this.confirming) {
        if (key.text?.toLowerCase() === 'y' && this.selected) {
          this.confirming = false;
          await this.submit(this.selected);
        } else if (key.text?.toLowerCase() === 'n' || key.name === 'escape' || key.name === 'enter') this.confirming = false;
      } else if (key.text === 'q') this.close();
      else if (key.text === 'o') this.location = '/';
      else if (key.name === 'escape' && this.history.length) await this.open(this.history.pop()!);
      else if (key.name === 'up' || key.name === 'down' || key.text === 'j' || key.text === 'k') {
        this.moveRow(key.name === 'up' || key.text === 'k' ? -1 : 1);
        this.message = '';
      } else if (key.name === 'tab' || key.name === 'left' || key.name === 'right' || key.text === 'h' || key.text === 'l') {
        const back = key.name === 'left' || key.text === 'h' || key.shift;
        this.moveAcross(back ? -1 : 1, key.name === 'tab');
        this.message = '';
      } else if (key.name === 'enter' && this.selected) {
        this.message = '';
        const pending = this.activate(this.selected);
        if (pending) await pending;
      }
    } catch (error) { this.message = error instanceof Error ? error.message : String(error); }
    finally { this.repeating = undefined; this.busy = false; if (this.running) this.redraw(); }
  }

  /** The focused slice of each visible control line can be styled without changing its width. */
  frame<T = string>(height: number, width: number, highlight?: (before: string, selected: string, after: string) => T): (string | T)[] {
    const lines: (string | T)[] = [];
    let focus = 0;
    const columns = Math.max(1, width);
    function line(text: string, selection?: { start: number; end: number }): void {
      const chars = Array.from(clean(text));
      if (!chars.length) lines.push('');
      for (let i = 0; i < chars.length; i += columns) {
        const end = Math.min(i + columns, chars.length);
        if (highlight && selection && selection.start < end && selection.end > i) {
          const from = Math.max(i, selection.start);
          const to = Math.min(end, selection.end);
          lines.push(highlight(chars.slice(i, from).join(''), chars.slice(from, to).join(''), chars.slice(to, end).join('')));
        } else lines.push(chars.slice(i, end).join(''));
      }
    }
    if (this.help) {
      for (const text of [
        'Tab / Shift+Tab   Next / previous field, button or link',
        '↓ j / ↑ k         Next / previous row',
        '← h / → l         Move within a row',
        'Enter             Edit a field, open a link or press a button',
        'While editing     Type text or use ←/→ for choices',
        'Enter / Tab       Keep the edit and move on',
        'Esc               Cancel the edit or go back',
        'Page Up / Down    Scroll',
        'o                 Open an address',
        'q                 Quit',
        'H / Esc           Close help',
      ]) line(text);
    } else {
      for (const row of this.rows) {
        if (lines.length) lines.push('');
        const control = row.control;
        if (!control) { line('  ' + row.text); continue; }
        const indent = '  ' + control.indent;
        let current = indent;
        let selection: { start: number; end: number } | undefined;
        const part = (text: string, col: number, caret = 0) => {
          if (current !== indent && Array.from(current + '  ' + text).length > columns) {
            line(current, selection);
            current = indent;
            selection = undefined;
          }
          if (current !== indent) current += '  ';
          if (control === this.selected && col === this.column && !this.confirming && this.location === undefined) {
            const start = Array.from(current).length;
            selection = { start, end: start + Array.from(text).length };
            focus = lines.length + Math.floor((start + caret) / columns);
          }
          current += text;
        };
        control.fields.forEach((field, col) => {
          const label = field.label + (field.required ? ' * ' : ' ');
          const chars = Array.from(field.text);
          const editor = this.edit?.field === field && !field.choices.length ? this.edit : undefined;
          if (editor) chars.splice(editor.cursor, 0, '│');
          const value = field.choices.length ? '‹' + field.text + '›' : '[' + chars.join('') + ']';
          part(label + value, col, editor ? Array.from(label).length + 1 + editor.cursor : 0);
        });
        part(row.text, -1);
        line(current, selection);
      }
      if (this.confirming || this.location !== undefined) {
        focus = lines.length;
        const prompt = this.confirming ? 'This cannot be undone. Confirm? [y/N]' : 'Open address  [' + this.location + '│]';
        line(prompt, { start: 0, end: Array.from(prompt).length });
      }
    }
    const status = height > 4 ? [this.help ? '' : clean(this.message)] : [];
    this.pageSize = Math.max(1, height - 3 - status.length);
    if (this.follow) this.offset = Math.min(focus, Math.max(this.offset, focus - this.pageSize + 1));
    this.offset = Math.min(Math.max(0, this.offset), Math.max(0, lines.length - this.pageSize));
    return [this.help ? 'Help' : clean(this.address || 'Open a scene'), '', ...lines.slice(this.offset, this.offset + this.pageSize),
      ...status, 'H Help'];
  }
}
