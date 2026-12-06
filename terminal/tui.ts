import { get, isList, isObject, jsonValueKey, keysOf, same } from '../src/json.ts';
import { argumentsOf, linkLabel } from '../src/presenter.ts';
import type { Json, JsonGroup, Path } from '../src/types.ts';
import type { SessionApp } from './session.ts';
import { directTalks, type Talk } from '../src/talks.ts';
import { clean, editLine } from './edit-line.ts';
import { TalkPane, type Line, type Span, type Tone } from './talk-pane.ts';
import { choicesOf, type Choice } from './choices.ts';
import { valueOf } from './text.ts';

export type CollapseMode = 'groups' | 'lists' | 'all';
type Control = { folded?: boolean; path: Path; node: JsonGroup; label: string; indent: string; fields: Field[] };
type Row = { tone?: Tone; styledLength?: number; text: string; path?: Path; control?: Control; split?: Split };
type Tab = Talk & { group: string; extras: Row[]; composer: Control; pane: TalkPane };
type Split = { group: string; tabs: Tab[]; main: Row[] };
type Field = { checklist?: Choice[]; name: string; label: string; schema: JsonGroup; required: boolean; choices: readonly Json[]; text: string };
type Edit = { field: Field; before: string; cursor: number; replace: boolean };
export type TuiKey = { name: string; text?: string; shift?: boolean };

const display = (value: Json): string => typeof value === 'string' ? value : JSON.stringify(value);
const id = (control?: Control) => JSON.stringify(control?.path);

/** Keep the scene's reading order and attach a row action to its stable row ID. */
function rowsOf(tree: JsonGroup, fieldsFor: (node: JsonGroup, path: Path) => Field[], paneFor: (path: Path) => TalkPane,
  foldedAt: (path: Path, kind: 'lists' | 'groups') => boolean): { rows: Row[]; tabs: Tab[] } {
  const rows: Row[] = [];
  const tabs: Tab[] = [];
  function visit(rows: Row[], node: Json, path: Path, label: string, depth: number): void {
    const pad = '  '.repeat(depth);
    if (isObject(node) && (node.$ === 'action' || node.$ === 'link' && typeof node.to === 'string')) {
      const title = typeof node.title === 'string' ? node.title : linkLabel(label);
      const text = node.$ === 'link' ? '→ ' + title : '[ ' + title + ' ]';
      const off = typeof node.off === 'string';
      if (off) rows.push({ path, tone: 'disabled', text: pad + text + '  ' + node.off });
      else rows.push({ text, control: { node, path, label: title, indent: pad, fields: fieldsFor(node, path) } });
    } else if (isList(node) || isObject(node)) {
      if (path.length) {
        const folded = foldedAt(path, isList(node) ? 'lists' : 'groups');
        rows.push({ text: (folded ? '▸ ' : '▾ ') + label, control: { path, node: {}, label, indent: pad, fields: [], folded } });
        if (folded) return;
      }
      const talks = directTalks(node, path);
      const main: Row[] = talks.length ? [] : rows;
      const group = JSON.stringify(path);
      const local = talks.map(talk => {
        const extras: Row[] = [];
        for (const key of keysOf(talk.node)) {
          if (!['title', 'lines', 'open', 'say', 'error'].includes(key)) visit(extras, get(talk.node, key)!, [...talk.path, key], key, 0);
        }
        const composer: Control = { path: [...talk.path, 'say'], node: isObject(talk.node.say) ? talk.node.say : {},
          label: 'Message', indent: '', fields: [] };
        return { ...talk, group, extras, composer, pane: paneFor(talk.path) };
      });
      tabs.push(...local);
      const firstMember = main.length;
      if (isList(node)) node.forEach((item, index) => {
        if (isObject(item) && item.$ === 'talk') return;
        const step = isObject(item) && typeof item.id === 'string' ? item.id : index;
        if (main.length > firstMember) main.push({ text: '' });
        visit(main, item, [...path, step], String(step), depth + 1);
      });
      else for (const key of keysOf(node)) {
        if (talks.some(talk => talk.key === key)) continue;
        if (!path.length && main.length > firstMember) main.push({ text: '' });
        visit(main, get(node, key)!, [...path, key], key, depth + Number(!!label));
      }
      if (local.length) rows.push({ path, text: '', split: { group, tabs: local, main } });
    } else rows.push({ path, tone: 'label', styledLength: 2 + Array.from(pad + label).length, text: pad + label + '  ' + display(node) });
  }
  visit(rows, tree, [], '', 0);
  return { rows, tabs };
}

function checkedValues(field: Field): Json[] {
  const value: unknown = field.text ? JSON.parse(field.text) : [];
  return Array.isArray(value) ? value : [];
}

function fieldsOf(action: JsonGroup): Field[] {
  return argumentsOf(action.input).map(({ name, schema, required }) => {
    const options = choicesOf(schema);
    const choices = options.length ? options.map(option => option.value) : schema.type === 'boolean' ? [false, true] : [];
    const checklist = schema.type === 'array' && schema.uniqueItems === true && schema.prefixItems === undefined ? choicesOf(schema.items) : [];
    const initial = schema.default !== undefined ? schema.default : required ? (checklist.length ? [] : choices[0]) : undefined;
    return { name, ...(checklist.length ? { checklist } : {}), label: typeof schema.title === 'string' ? schema.title : linkLabel(name), schema, required, choices,
      text: initial === undefined ? '' : checklist.length ? JSON.stringify(initial) : display(initial) };
  });
}

/** One keyboard presenter for a native terminal and the showcase. Each key is handled against the displayed scene. */
export class Tui<Context> {
  private readonly folds = new Map<string, boolean>();
  private readonly initialFold: CollapseMode | undefined;
  private tree: JsonGroup | undefined;
  private rows: Row[] = [];
  private tabs: Tab[] = [];
  private active: Tab | undefined;
  private composing = false;
  private mainFocus: { path: string; column: number } | undefined;
  private readonly panes = new Map<string, TalkPane>();
  private readonly visibleTabs = new Map<string, string>();
  private readonly offsets = new Map<string, number>();
  private readonly anchors = new Map<string, { key: string; gap: number }>();
  private mainView = { offset: 0, follow: true };
  private scrollRegion = '';
  private selected: Control | undefined;
  // A negative column selects the button at the end of a control row.
  private column = -1;
  private edit: Edit | undefined;
  private confirming = false;
  private help = false;
  private readonly drafts = new Map<string, { schema: Json; fields: Field[] }>();
  private repeating: { control: Control; remaining: number } | undefined;
  private locationCursor = 0;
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

  constructor(app: SessionApp<Context>, context: Context, redraw: () => void, collapsed?: CollapseMode) {
    this.initialFold = collapsed;
    this.app = app;
    this.context = context;
    this.redraw = redraw;
  }

  get inTalk(): boolean { return !!this.active; }
  get editing(): boolean { return this.composing || !!this.edit || this.location !== undefined; }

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
    this.tree = undefined;
    this.address = address;
    this.tabs = []; this.active = undefined; this.composing = false; this.mainFocus = undefined;
    this.visibleTabs.clear(); this.offsets.clear(); this.anchors.clear(); this.scrollRegion = '';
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
        this.tree = answer.tree;
        this.buildRows(answer.tree);
      } else if ('sentence' in answer) {
        this.tree = undefined;
        this.active = undefined; this.tabs = []; this.composing = false;
        this.rows = []; this.edit = undefined; this.confirming = false; this.selected = undefined; this.message = answer.sentence;
      }
      this.redraw();
    });
    if (generation !== this.generation) { stop(); return; }
    this.stop = stop;
    watching = true;
    if (moved && moved !== address) await this.open(moved);
  }

  private buildRows(tree: JsonGroup): void {
    const previous = this.selected;
    const built = rowsOf(tree, (node, path) => this.fieldsFor(node, path), path => {
      const key = JSON.stringify([this.address, path]);
      let pane = this.panes.get(key);
      if (!pane) { pane = new TalkPane(); this.panes.set(key, pane); }
      return pane;
    }, (path, kind) => this.folds.get(JSON.stringify([this.address, path])) ?? (this.initialFold === 'all' || this.initialFold === kind));
    this.rows = built.rows;
    this.tabs = built.tabs;
    if (this.active) {
      this.active = this.tabs.find(tab => tab.pane === this.active!.pane);
      if (!this.active) this.leaveTalk();
    }
    const controls = this.controls();
    const current = controls.find(item => id(item) === id(this.selected));
    if (!current || !previous || !same(previous.node, current.node)) {
      if (this.edit || this.confirming) this.message = 'This action changed. Choose it again.';
      this.edit = undefined;
      this.confirming = false;
      this.column = -1;
    }
    this.selected = current ?? controls[0];
  }

  close(): void {
    this.running = false; this.generation++; this.stop?.(); this.stop = undefined;
    this.redraw();
  }

  private controls(): Control[] {
    const collect = (rows: Row[]): Control[] => rows.flatMap(row => row.split ? collect(row.split.main) : row.control ? [row.control] : []);
    return this.active ? [...collect(this.active.extras), this.active.composer] : collect(this.rows);
  }

  private cycleTalk(delta: number): void {
    if (!this.tabs.length) return;
    if (!this.active) {
      this.mainView = { offset: this.offset, follow: this.follow };
      this.mainFocus = this.selected ? { path: id(this.selected), column: this.column } : undefined;
    }
    this.follow = true;
    const cycle = [undefined, ...this.tabs];
    this.active = cycle[(cycle.indexOf(this.active) + delta + cycle.length) % cycle.length];
    this.edit = undefined;
    this.message = '';
    this.composing = !!this.active;
    if (this.active) {
      for (const tab of this.tabs) {
        if (tab.path.every((step, i) => step === this.active!.path[i])) this.visibleTabs.set(tab.group, tab.key);
      }
      this.selected = this.active.composer;
      this.column = -1;
    } else this.leaveTalk();
  }

  private leaveTalk(): void {
    this.offset = this.mainView.offset;
    this.follow = this.mainView.follow;
    this.active = undefined;
    this.composing = false;
    const controls = this.controls();
    this.selected = controls.find(control => id(control) === this.mainFocus?.path) ?? controls[0];
    this.column = this.mainFocus?.column ?? -1;
    this.message = '';
  }

  private async sendMessage(tab: Tab, confirmed = false): Promise<void> {
    const say = tab.node.say;
    if (tab.node.open === false || !isObject(say) || say.$ !== 'action' || typeof say.off === 'string') {
      this.message = isObject(say) && typeof say.off === 'string' ? say.off : 'This talk is read-only.';
      return;
    }
    if (!tab.pane.draft.trim()) return;
    if (say.effect === 'destroy' && !confirmed) { this.composing = false; this.confirming = true; return; }
    const field: Field = { name: 'line', label: 'Message', schema: { type: 'string' }, required: true, choices: [], text: tab.pane.draft };
    if (await this.submit({ ...tab.composer, fields: [field] })) {
      tab.pane.draft = ''; tab.pane.cursor = 0; tab.pane.follow(); this.message = '';
    }
  }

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
        try {
          const parsed: Json = JSON.parse(f.text);
          if (f.schema.type !== 'array' || isList(parsed)) return [f.name, parsed];
        } catch { /* Fall through to the terminal's typed argument syntax. */ }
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
      this.edit = { field, before: field.text, cursor: field.checklist ? 0 : Array.from(field.text).length, replace: true };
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
    if (field.checklist) {
      const options = field.checklist;
      if (key.name === 'down') edit.cursor = (edit.cursor + 1) % options.length;
      else if (key.name === 'up') edit.cursor = (edit.cursor + options.length - 1) % options.length;
      else if (key.text === ' ') {
        const selected = checkedValues(field);
        const value = options[edit.cursor]!.value;
        const index = selected.findIndex(item => jsonValueKey(item) === jsonValueKey(value));
        if (index < 0) selected.push(value);
        else selected.splice(index, 1);
        field.text = JSON.stringify(selected);
      }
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
    const next = editLine(field.text, edit.cursor, key, edit.replace);
    field.text = next.text;
    edit.cursor = next.cursor;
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
      const switching = key.name === 'cycle' || (!this.edit && (key.text === 't' || key.text === 'T'));
      if (!switching) this.follow = true;
      if (this.location !== undefined) {
        if (key.name === 'enter' && this.location.startsWith('/')) await this.open(this.location, true);
        else if (key.name === 'escape') this.location = undefined;
        else {
          const next = editLine(this.location, this.locationCursor, key);
          this.location = next.text; this.locationCursor = next.cursor;
        }
      } else if (key.name === 'cycle' && !this.help && !this.confirming && !this.edit) {
        this.cycleTalk(key.shift ? -1 : 1);
      } else if (this.active && (key.name === 'scrollup' || key.name === 'scrolldown') && !this.help && !this.confirming) {
        this.active.pane.scroll(key.name === 'scrollup' ? -1 : 1, false);
      } else if (this.active && !this.confirming && !this.help &&
        (['pageup', 'pagedown'].includes(key.name) || this.composing && ['up', 'down'].includes(key.name))) {
        this.active.pane.scroll(key.name.endsWith('up') ? -1 : 1, key.name.startsWith('page'));
      } else if (this.active && this.composing) {
        if (key.name === 'escape') this.composing = false;
        else if (key.name === 'enter') await this.sendMessage(this.active);
        else if (key.name === 'tab') { this.composing = false; this.moveAcross(key.shift ? -1 : 1, true); }
        else this.active.pane.edit(key);
      } else if (this.edit) {
        this.editKey(this.edit, key);
      } else if (key.text === 'H' || (this.help && key.name === 'escape')) {
        this.help = !this.help;
        this.offset = 0;
      } else if (key.name === 'pageup' || key.name === 'pagedown') {
        this.follow = false;
        this.anchors.delete(this.scrollRegion);
        const delta = this.pageSize * (key.name === 'pageup' ? -1 : 1);
        if (this.scrollRegion && !this.help) this.offsets.set(this.scrollRegion, (this.offsets.get(this.scrollRegion) ?? 0) + delta);
        else this.offset += delta;
      } else if (this.help) {
        return;
      } else if (this.confirming) {
        if (key.text?.toLowerCase() === 'y' && this.selected) {
          this.confirming = false;
          if (this.active && this.selected === this.active.composer) {
            this.composing = true;
            await this.sendMessage(this.active, true);
          } else await this.submit(this.selected);
        } else if (key.text?.toLowerCase() === 'n' || key.name === 'escape' || key.name === 'enter') this.confirming = false;
      } else if (key.text === 't' || key.text === 'T') this.cycleTalk(key.text === 't' ? 1 : -1);
      else if (this.active && this.active.composer === this.selected && key.name === 'enter') this.composing = true;
      else if (this.active && key.name === 'escape') this.leaveTalk();
      else if (key.text === 'q') this.close();
      else if (key.text === 'o') { this.location = '/'; this.locationCursor = 1; }
      else if (key.name === 'escape' && this.history.length) await this.open(this.history.pop()!);
      else if (key.name === 'up' || key.name === 'down' || key.text === 'j' || key.text === 'k') {
        this.moveRow(key.name === 'up' || key.text === 'k' ? -1 : 1);
        this.message = '';
      } else if (this.tree && this.selected?.folded !== undefined &&
        (['enter', 'left', 'right'].includes(key.name) || key.text === 'h' || key.text === 'l')) {
        const folded = key.name === 'enter' ? !this.selected.folded : key.name === 'left' || key.text === 'h';
        this.folds.set(JSON.stringify([this.address, this.selected.path]), folded);
        this.buildRows(this.tree);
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

  /** Each split only lays out its own group. Selection ranges are merged before terminal colours are applied. */
  frame<T = string>(height: number, width: number, highlight?: (before: string, selected: string, after: string) => T,
    paint?: (line: Line) => T): (string | T)[] {
    if (height <= 3) return ['', clean(this.address), 'H Help'].slice(3 - Math.max(0, height));
    const columns = Math.max(1, width);
    const status = height > 4 ? [this.help ? '' : clean(this.message)] : [];
    const pageSize = this.pageSize = Math.max(1, height - 3 - status.length);
    this.scrollRegion = '';
    const wrap = (text: string, size: number, start = -1, length = 0, caret = start, spans: Span[] = []): Line[] => {
      const chars = Array.from(clean(text));
      const out: Line[] = [];
      for (let i = 0; i < Math.max(1, chars.length); i += size) {
        const end = Math.min(i + size, chars.length);
        const line: Line = { text: chars.slice(i, end).join('') };
        if (start < end && start + length > i) {
          line.selection = { start: Math.max(0, start - i), end: Math.min(end, start + length) - i };
          line.focused = caret >= i && caret < end;
        }
        line.spans = spans.filter(span => span.start < end && span.end > i).map(span => ({
          tone: span.tone, start: Math.max(0, span.start - i), end: Math.min(end, span.end) - i,
        }));
        out.push(line);
      }
      return out;
    };

    const viewport = (lines: Line[], size: number, region: string): Line[] => {
      const focus = lines.findIndex(line => line.focused);
      let offset = region ? this.offsets.get(region) ?? 0 : this.offset;
      const sceneRegion = !this.help && (!region || region.startsWith('main:'));
      const manual = sceneRegion && (this.active && region ? !this.mainView.follow : !this.active && !this.follow);
      const anchor = manual && this.anchors.get(region);
      if (anchor) {
        const index = lines.findIndex(line => line.anchor === anchor.key);
        if (index >= 0) offset = index - anchor.gap;
      }
      if (!manual && this.follow && focus >= 0) offset = Math.min(focus, Math.max(offset, focus - size + 1));
      offset = Math.min(Math.max(0, offset), Math.max(0, lines.length - size));
      if (manual) {
        const gap = lines.slice(offset, offset + size).findIndex(line => line.anchor !== undefined);
        if (gap >= 0) this.anchors.set(region, { key: lines[offset + gap]!.anchor!, gap });
      }
      if (region) {
        this.offsets.set(region, offset);
        const mainWithoutControls = region.startsWith('main:') && !this.active && !this.selected;
        if ((focus >= 0 || mainWithoutControls) && lines.length > size && !this.scrollRegion) this.scrollRegion = region;
      } else this.offset = offset;
      return lines.slice(offset, offset + size);
    };

    const controlLines = (row: Row, control: Control, size: number): Line[] => {
      const out: Line[] = [];
      const indent = '  ' + control.indent;
      let text = indent, start = -1, length = 0, caret = -1;
      let spans: Span[] = [];
      const flush = () => { out.push(...wrap(text, size, start, length, caret, spans)); spans = []; text = indent; start = -1; length = 0; };
      const part = (value: string, col: number, tone: Tone, styledLength: number, cursor = 0) => {
        if (text !== indent && Array.from(text + '  ' + value).length > size) flush();
        if (text !== indent) text += '  ';
        if (control === this.selected && col === this.column && !this.confirming && this.location === undefined) {
          start = Array.from(text).length; length = Array.from(value).length; caret = start + cursor;
        }
        const from = Array.from(text).length;
        spans.push({ start: from, end: from + styledLength, tone });
        text += value;
      };
      control.fields.forEach((field, col) => {
        if (field.checklist) {
          const selected = checkedValues(field);
          const label = field.label + (field.required ? ' *' : '');
          part(label + ' [' + selected.length + ' selected]', col, 'label', Array.from(label).length);
          if (this.edit?.field === field) {
            start = -1; length = 0;
            flush();
            field.checklist.forEach((option, i) => {
              const checked = selected.some(value => jsonValueKey(value) === jsonValueKey(option.value));
              const text = indent + '  [' + (checked ? 'x' : ' ') + '] ' + option.label;
              const cursor = i === this.edit!.cursor ? Array.from(indent).length + 2 : -1;
              out.push(...wrap(text, size, cursor, cursor < 0 ? 0 : Array.from(text).length - cursor));
            });
          }
          return;
        }
        const label = field.label + (field.required ? ' * ' : ' ');
        const chars = Array.from(field.text);
        const editor = this.edit?.field === field && !field.choices.length ? this.edit : undefined;
        if (editor) chars.splice(editor.cursor, 0, '│');
        const value = field.choices.length ? '‹' + field.text + '›' : '[' + chars.join('') + ']';
        part(label + value + (this.edit?.field === field && field.choices.length ? ' ← → choose' : ''), col, 'label', Array.from(label).length, editor ? Array.from(label).length + 1 + editor.cursor : 0);
      });
      part(row.text, -1, control.folded !== undefined ? 'heading' : control.node.$ === 'link' ? 'link' : 'button', Array.from(row.text).length);
      flush();
      return out;
    };

    const talkLines = (tab: Tab, tabs: Tab[], size: number, paneHeight = pageSize): Line[] => {
      const clip = (text: string) => Array.from(clean(text)).slice(0, size).join('');
      const title = tabs.length === 1 ? tab.title : tabs.map(each => each === tab ? '[' + each.title + ']' : each.title).join(' · ');
      const focused = !this.confirming && this.location === undefined && this.selected === tab.composer;
      const composer = tab.pane.composer(size, Math.max(1, Math.min(3, paneHeight - 3)), focused, this.active === tab && this.composing);
      const rule = { text: '─'.repeat(size) };
      if (paneHeight <= 2) return paneHeight === 1 ? composer : [rule, ...composer];
      const available = paneHeight - composer.length - 1;
      const head = wrap(title, size).slice(0, Math.max(1, available - 1));
      const extras = rows(tab.extras, size);
      const say = tab.node.say;
      const reason = tab.node.error ?? (tab.node.open === false ? 'This talk has ended.' :
        isObject(say) ? say.off : 'Read-only');
      if (typeof reason === 'string') extras.push(...wrap(reason, size));
      const extraHeight = Math.min(extras.length, Math.floor((available - head.length) / 2));
      const transcriptHeight = available - head.length - extraHeight;
      const transcript = transcriptHeight ? tab.pane.transcript(tab, size, transcriptHeight) : [];
      return [...head, ...transcript.map(text => ({ text: clip(text) })), ...viewport(extras, extraHeight, 'extras:' + JSON.stringify(tab.path)), rule, ...composer];
    };

    const joinPanes = (left: Line[], right: Line[], leftWidth: number): Line[] => {
      const offset = leftWidth + 3;
      return Array.from({ length: Math.max(left.length, right.length) }, (_, index) => {
        const a = left[index], b = right[index];
        const first = a?.text ?? '';
        const text = first + ' '.repeat(Math.max(0, leftWidth - Array.from(first).length)) + ' │ ' + (b?.text ?? '');
        const line: Line = { text, focused: !!(a?.focused || b?.focused) };
        line.spans = [...a?.spans ?? [], ...(b?.spans ?? []).map(span => ({ tone: span.tone, start: offset + span.start, end: offset + span.end }))];
        if (a?.selection) line.selection = a.selection;
        else if (b?.selection) line.selection = { start: offset + b.selection.start, end: offset + b.selection.end };
        return line;
      });
    };

    const splitLines = (split: Split, size: number): Line[] => {
      const tab = split.tabs.find(each => each.key === this.visibleTabs.get(split.group)) ?? split.tabs[0]!;
      const active = !!this.active && tab.path.every((step, i) => step === this.active!.path[i]);
      if (!split.main.length || size < 52 && active) return talkLines(tab, split.tabs, size);
      if (size < 52) return rows(split.main, size);
      const leftWidth = Math.round((size - 3) * 0.6);
      const right = talkLines(tab, split.tabs, size - leftWidth - 3);
      const left = viewport(rows(split.main, leftWidth), pageSize, 'main:' + split.group);
      return joinPanes(left, right, leftWidth);
    };

    const rows = (group: Row[], size: number): Line[] => {
      const out: Line[] = [];
      for (const row of group) {
        const start = out.length;
        if (row.split) out.push(...splitLines(row.split, size));
        else if (row.control) out.push(...controlLines(row, row.control, size));
        else {
          const text = row.text ? '  ' + row.text : '';
          const spans = row.tone ? [{ start: 0, end: row.styledLength ?? Array.from(text).length, tone: row.tone }] : [];
          out.push(...wrap(text, size, -1, 0, -1, spans));
        }
        const path = row.path ?? row.control?.path;
        if (path) for (let i = start; i < out.length; i++) out[i]!.anchor ??= JSON.stringify([path, i - start]);
      }
      return out;
    };
    const help = [
      'Widgets',
      '→ Link            Enter follows the link.',
      '▸ / ▾ Heading     Right/l unfolds, Left/h folds. Enter toggles.',
      'Quantity [2]      Enter edits. Enter or Tab keeps the edit. Esc restores it.',
      'Product * ‹Tea›   Choose one. Enter edits, ←/→ cycle, Space advances.',
      'Products [2 selected]   Enter opens the list. ↑/↓ move, Space toggles.',
      '                        Enter or Tab accepts. Esc restores the selection.',
      '*                 Required field.',
      '[ Add an item ]   Enter runs the action. A disabled action shows its reason.',
      'Confirm? [y/N]    y confirms. n, Enter or Esc cancels.',
      'Below the rule    Type a message and press Enter to send.',
      '',
      'Editing',
      '← / →, Home / End    Move the cursor in text.',
      'Ctrl+W               Delete the previous word. Ctrl+Backspace also works where forwarded.',
      'Ctrl+U               Delete to the start. Ctrl+Shift+Backspace clears the line where forwarded.',
      '',
      'Navigation',
      'Tab / Shift+Tab   Next / previous control',
      '↓ j / ↑ k         Next / previous row',
      '← h / → l         Move between fields and the action button',
      't / T             Cycle forward / back through talks and the scene',
      'Ctrl+T            Cycle while typing, where the terminal forwards it',
      'In a talk         Enter sends. Esc keeps the draft and ends typing.',
      '↑ / ↓, Ctrl+K/J   Scroll one transcript line while typing',
      'Page Up / Down    Scroll one page',
      'Esc               Cancel a field edit or go back',
      'o                 Edit an address. Enter opens it. Esc cancels.',
      'q                 Quit',
      'H / Esc           Close help',
    ];
    const helpLines = (size: number): Line[] => help.flatMap(entry => {
      const out: Line[] = [];
      let rest = entry;
      while (Array.from(rest).length > size) {
        const chars = Array.from(rest);
        const space = chars.slice(0, size + 1).lastIndexOf(' ');
        const end = space > 0 ? space : size;
        out.push({ text: chars.slice(0, end).join('').trimEnd() });
        rest = chars.slice(end).join('').trimStart();
      }
      out.push({ text: rest });
      return out;
    });
    const scenePane = (group: Row[], size: number, region: string): Line[] => {
      const content = this.help ? helpLines(size) : rows(group, size);
      if (!this.help && (this.confirming || this.location !== undefined)) {
        const chars = Array.from(this.location ?? '');
        chars.splice(this.locationCursor, 0, '│');
        const prompt = this.confirming ? 'This cannot be undone. Confirm? [y/N]' : 'Open address  [' + chars.join('') + ']';
        content.push(...wrap(prompt, size, 0, Array.from(prompt).length));
      }
      const shown = viewport(content, pageSize, this.help ? '' : region);
      while (shown.length < pageSize) shown.push({ text: '' });
      const clip = (text: string): Line => ({ text: Array.from(clean(text)).slice(0, size).join('') });
      return [clip(this.help ? 'Help' : this.address || 'Open a scene'), { text: '' }, ...shown, ...status.map(clip), clip('H Help')];
    };
    const root = this.rows.length === 1 ? this.rows[0]?.split : undefined;
    let frame: Line[];
    if (root && columns >= 52) {
      const leftWidth = Math.round((columns - 3) * 0.6);
      const tab = root.tabs.find(each => each.key === this.visibleTabs.get(root.group)) ?? root.tabs[0]!;
      frame = joinPanes(scenePane(root.main, leftWidth, 'main:' + root.group),
        talkLines(tab, root.tabs, columns - leftWidth - 3, height), leftWidth);
    } else if (columns < 52 && this.active && !this.help && !this.confirming && this.location === undefined) {
      frame = talkLines(this.active, this.tabs.filter(tab => tab.group === this.active!.group), columns, height - Number(!!this.message));
      if (this.message) frame.unshift({ text: Array.from(clean(this.message)).slice(0, columns).join('') });
    } else frame = scenePane(this.rows, columns, '');
    return frame.map(line => {
      if (paint) return paint(line);
      const { text, selection } = line;
      if (!selection || !highlight) return text;
      const chars = Array.from(text);
      return highlight(chars.slice(0, selection.start).join(''), chars.slice(selection.start, selection.end).join(''), chars.slice(selection.end).join(''));
    });
  }
}
