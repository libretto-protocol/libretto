import { get, isList, isObject, keysOf, same } from '../src/json.ts';
import { argumentsOf, linkLabel } from '../src/presenter.ts';
import type { Json, JsonGroup, Path } from '../src/types.ts';
import type { SessionApp } from './session.ts';
import { valueOf } from './text.ts';

type Control = { path: Path; node: JsonGroup; label: string };
type Row = { text: string; control?: Control };
type Field = { name: string; label: string; schema: JsonGroup; required: boolean; choices: readonly Json[]; text: string };
type Form = { control: Control; fields: Field[]; focus: number; cursor: number; replace: boolean; confirm: boolean };
export type TuiKey = { name: string; text?: string; shift?: boolean };

const clean = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
const display = (value: Json): string => typeof value === 'string' ? value : JSON.stringify(value);
const id = (control?: Control) => JSON.stringify(control?.path);

/** Keep the scene's reading order and attach a row action to its stable row ID. */
function rowsOf(tree: JsonGroup): Row[] {
  const rows: Row[] = [];
  function visit(node: Json, path: Path, label: string, depth: number): void {
    const pad = '  '.repeat(depth);
    if (isObject(node) && (node.$ === 'action' || node.$ === 'link' && typeof node.to === 'string')) {
      const title = typeof node.title === 'string' ? node.title : linkLabel(label);
      const text = node.$ === 'link' ? '→ ' + title : '[ ' + title + ' ]';
      const off = typeof node.off === 'string';
      rows.push({ text: pad + text + (off ? '  ' + node.off : ''), ...(off ? {} : { control: { node, path, label: title } }) });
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
  private form: Form | undefined;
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

  get editing(): boolean { return !!this.form || this.location !== undefined; }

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
    this.rows = []; this.selected = undefined; this.form = undefined; this.version = undefined;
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
        this.rows = rowsOf(answer.tree);
        const controls = this.controls();
        this.selected = controls.find(item => id(item) === id(this.selected)) ?? controls[0];
        const form = this.form;
        if (form && !controls.some(item => id(item) === id(form.control) && same(item.node, form.control.node))) {
          this.form = undefined;
          this.message = 'This action changed. Choose it again.';
        }
      } else if ('sentence' in answer) {
        this.rows = []; this.form = undefined; this.selected = undefined; this.message = answer.sentence;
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

  private async submit(control: Control, fields: Field[]): Promise<void> {
    const input = Object.fromEntries(fields.filter(f => f.text !== '').map(f => {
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
    if (!this.running || this.generation !== generation) return;
    if (!answer.taken) {
      this.message = answer.sentence;
      if (this.form) {
        this.form.confirm = false;
        const index = fields.findIndex(f => answer.issues && Object.prototype.hasOwnProperty.call(answer.issues, f.name));
        if (index >= 0) {
          this.focusField(index);
          const field = fields[index]!;
          this.message = field.label + ': ' + answer.issues![field.name];
        }
      }
      return;
    }
    this.form = undefined;
    this.message = answer.value === undefined ? control.label + ' completed.' : display(answer.value);
    if (answer.moved) await this.open(answer.moved, true);
  }

  private focusField(index: number): void {
    const form = this.form!;
    form.focus = index; form.cursor = Array.from(form.fields[index]?.text ?? '').length; form.replace = true;
  }

  private formKey(form: Form, key: TuiKey): void | Promise<void> {
    if (key.name === 'escape') { this.form = undefined; this.message = ''; return; }
    if (form.confirm) {
      if (key.text?.toLowerCase() === 'y') return this.submit(form.control, form.fields);
      else if (key.text?.toLowerCase() === 'n' || key.name === 'enter') this.form = undefined;
      return;
    }
    const count = form.fields.length + 1;
    if (key.name === 'tab' || key.name === 'up' || key.name === 'down') {
      const back = key.name === 'up' || key.shift;
      this.focusField((form.focus + (back ? -1 : 1) + count) % count);
      return;
    }
    if (key.name === 'enter') {
      if (form.focus < form.fields.length) this.focusField(form.focus + 1);
      else if (form.control.node.effect === 'destroy') form.confirm = true;
      else return this.submit(form.control, form.fields);
      return;
    }
    const field = form.fields[form.focus];
    if (!field) return;
    if (field.choices.length) {
      if (key.name === 'left' || key.name === 'right' || key.text === ' ') {
        const choices = [...(field.required ? [] : ['']), ...field.choices.map(display)];
        const index = choices.indexOf(field.text);
        field.text = choices[(index + (key.name === 'left' ? -1 : 1) + choices.length) % choices.length]!;
      }
      return;
    }
    const chars = Array.from(field.text);
    if (key.name === 'left') form.cursor = Math.max(0, form.cursor - 1);
    else if (key.name === 'right') form.cursor = Math.min(chars.length, form.cursor + 1);
    else if (key.name === 'home') form.cursor = 0;
    else if (key.name === 'end') form.cursor = chars.length;
    else if (key.name === 'backspace' && form.cursor) chars.splice(--form.cursor, 1);
    else if (key.name === 'delete') chars.splice(form.cursor, 1);
    else if (key.text) {
      if (form.replace) { chars.length = 0; form.cursor = 0; }
      const typed = Array.from(clean(key.text));
      chars.splice(form.cursor, 0, ...typed); form.cursor += typed.length;
    } else return;
    field.text = chars.join(''); form.replace = false;
  }

  async key(key: TuiKey): Promise<void> {
    if (!this.running || this.busy) return;
    this.busy = true;
    try {
      this.follow = true;
      if (this.location !== undefined) {
        if (key.name === 'enter' && this.location.startsWith('/')) await this.open(this.location, true);
        else if (key.name === 'escape') this.location = undefined;
        else if (key.name === 'backspace') this.location = Array.from(this.location).slice(0,-1).join('');
        else if (key.text) this.location += clean(key.text);
      } else if (this.form) {
        const submitted = this.formKey(this.form, key);
        if (submitted) await submitted;
      }
      else if (key.text === 'q') this.close();
      else if (key.text === 'o') this.location = '/';
      else if (key.name === 'escape' && this.history.length) await this.open(this.history.pop()!);
      else if (key.name === 'pageup' || key.name === 'pagedown') {
        this.follow = false; this.offset += this.pageSize * (key.name === 'pageup' ? -1 : 1);
      } else if (key.name === 'up' || key.name === 'down' || key.name === 'tab') {
        const controls = this.controls();
        const delta = key.name === 'up' || key.shift ? -1 : 1;
        if (controls.length) this.selected = controls[(controls.indexOf(this.selected!) + delta + controls.length) % controls.length];
        this.message = '';
      } else if (key.name === 'enter' && this.selected) {
        const control = this.selected;
        this.message = '';
        if (control.node.$ === 'link' && typeof control.node.to === 'string') await this.open(control.node.to, true);
        else {
          const fields = fieldsOf(control.node);
          if (fields.length || control.node.effect === 'destroy') {
            this.form = { control, fields, focus: 0, cursor: 0, replace: true, confirm: !fields.length };
            this.focusField(0);
          } else await this.submit(control, []);
        }
      }
    } catch (error) { this.message = error instanceof Error ? error.message : String(error); }
    finally { this.busy = false; if (this.running) this.redraw(); }
  }

  /** Plain text rows, cropped to the viewport, with the focused control kept in view. */
  frame(height: number, width: number): string[] {
    const out: string[] = [];
    let focus = 0;
    const add = (text: string, selected = false) => {
      if (selected) focus = out.length;
      const chars = Array.from((selected ? '› ' : '  ') + clean(text));
      for (let i = 0; i < chars.length; i += Math.max(1, width)) out.push(chars.slice(i, i + Math.max(1, width)).join(''));
    };
    for (const row of this.rows) add(row.text, !!this.selected && !this.form && row.control === this.selected);
    const form = this.form;
    if (form) {
      add(''); add(form.control.label);
      if (form.confirm) add('This cannot be undone. Confirm? [y/N]', true);
      else {
        form.fields.forEach((f, i) => {
          const selected = i === form.focus;
          const chars = Array.from(f.text);
          if (selected && !f.choices.length) chars.splice(form.cursor, 0, '│');
          add(f.label + (f.required ? ' *' : '') + '  ' + (f.choices.length ? '‹ ' + f.text + ' ›' : '[' + chars.join('') + ']'), selected);
        });
        add('[ ' + form.control.label + ' ]', form.focus === form.fields.length);
      }
    }
    if (this.location !== undefined) add('Open address  [' + this.location + '│]', true);
    const help = this.location !== undefined ? 'Enter open · Esc cancel' : form ? (form.confirm ? 'Y confirm · N cancel' : 'Tab/Shift+Tab fields · ←/→ choices · Enter next/submit · Esc cancel')
      : '↑/↓ select · Enter open/run · Esc back · PgUp/PgDn scroll · o address · q quit';
    this.pageSize = Math.max(1, height - 3);
    if (this.follow) this.offset = Math.min(focus, Math.max(this.offset, focus - this.pageSize + 1));
    this.offset = Math.min(Math.max(0, this.offset), Math.max(0, out.length - this.pageSize));
    return [clean(this.address || 'Open a scene'), ...out.slice(this.offset, this.offset + this.pageSize), clean(this.message), help];
  }
}
