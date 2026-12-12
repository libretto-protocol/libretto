import { get, isList, isObject, itemsOf, jsonValueKey, keysOf, markOf, membersOf, same } from '../src/json.ts';
import { NODE_MEMBERS, fieldsOf as ownMembersOf } from '../src/apply.ts';
import { argumentsOf, currentSidebarRow, mainConversation, sidebarControl, linkLabel, valueOf as heldBy, wordsOf } from '../src/presenter.ts';
import type { Json, JsonGroup, Path } from '../src/types.ts';
import { following, type SessionApp } from './session.ts';
import type { Conversation } from '../src/conversations.ts';
import { clean, editLine } from './edit-line.ts';
import { ConversationPane, type Line, type Span, type Tone } from './conversation-pane.ts';
import { choicesOf, type Choice } from './choices.ts';
import { valueOf } from './text.ts';

export type CollapseMode = 'groups' | 'lists' | 'all';
type Control = { folded?: boolean; path: Path; node: JsonGroup; label: string; indent: string; fields: Field[] };
type Row = { current?: boolean; tone?: Tone; styledLength?: number; text: string; path?: Path; control?: Control; conversation?: Tab; sidebar?: Sidebar; across?: Row[][] };
type Tab = Conversation & { extras: Row[]; composer: Control; pane: ConversationPane };
type Sidebar = { narrow: boolean; beside: boolean; after: boolean; content: Row[]; main: Row[] };
type Field = { checklist?: Choice[]; name: string; label: string; schema: JsonGroup; required: boolean; choices: readonly Json[]; text: string };
type FocusPane = { controls: Control[]; conversation?: Tab };
type Edit = { field: Field; before: string; cursor: number; replace: boolean };
export type TuiKey = { name: string; text?: string; shift?: boolean; pane?: number };

const display = (value: Json): string => typeof value === 'string' ? value : JSON.stringify(value);
const id = (control?: Control) => JSON.stringify(control?.path);

/** Keep the scene's reading order and attach a row action to its stable row ID. */
/** What a TUI renderer is given beside its node: where it is, the rows to add to, and the TUI's own tools. */
export type TuiAt = {
  readonly path: Path;
  /** Its key, or a row's id. */
  readonly label: string;
  /** How far it is indented, in steps of two spaces. */
  readonly depth: number;
  /** The rows it adds to. */
  readonly rows: TuiRow[];
  /** Adds a child's rows as the presenter draws it. */
  readonly visit: (rows: TuiRow[], node: Json, path: Path, label: string, depth: number) => void;
  /** A sidebar's own region. */
  readonly sidebar: (node: JsonGroup, path: Path, label: string) => Sidebar;
  /** The fields an action's form has, keeping what was typed. */
  readonly fieldsFor: (node: JsonGroup, path: Path) => Field[];
  /** The pane that holds a conversation's transcript and composer. */
  readonly paneFor: (path: Path) => ConversationPane;
  /** Whether a list or group heading is folded. */
  readonly foldedAt: (path: Path, kind: 'lists' | 'groups') => boolean;
};
/** Adds a node's rows. */
export type TuiRenderer = (node: Json, at: TuiAt) => void;
/** A presenter for the TUI: a renderer for each kind and named part it draws (see `tuiPresenter`). */
export type TuiPresenter = { readonly [kindOrPart: string]: TuiRenderer };
/** A row the TUI shows: text, and the control, region or pane it stands for. */
export type TuiRow = Row;

/**
 * The TUI presenter: a renderer for each kind (`value`, `group`, `list`, `action`, `link`) and named part (`sidebar`,
 * `conversation`), each adding the rows a keyboard moves through: a control for an action or a link, a folding heading for a
 * group or a list, a region for a sidebar and a pane for a conversation. Give it to the TUI, or spread it and put your own
 * renderer in place of one.
 */
export const tuiPresenter: TuiPresenter = {
  action: (node, at) => {
    if (!isObject(node)) return;
    const { path, label, depth, rows } = at;
    const pad = '  '.repeat(depth);
      const title = typeof node.title === 'string' ? node.title : linkLabel(label);
      const text = node.$ === 'link' ? '→ ' + title : '[ ' + title + ' ]';
      const off = typeof node.off === 'string';
      if (off) rows.push({ path, tone: 'disabled', text: pad + text + '  ' + node.off });
      else rows.push({ text, control: { node, path, label: title, indent: pad, fields: at.fieldsFor(node, path) } });
  },

  link: (node, at) => {
    if (!isObject(node) || typeof node.to !== 'string') return (tuiPresenter.group as TuiRenderer)(node, at);
    return (tuiPresenter.action as TuiRenderer)(node, at);
  },

  sidebar: (node, at) => {
    at.rows.push({ path: at.path, text: '', sidebar: at.sidebar(node as JsonGroup, at.path, at.label) });
  },

  conversation: (node, at) => {
    if (!isObject(node)) return;
    const { path, label, depth, rows } = at;
    const pad = '  '.repeat(depth);
      const extras: Row[] = [];
      // Its approvals by their `id`, then the app's own members; its `say` is the composer (spec 7.1, 3.8).
      if (isList(node.approvals)) at.visit(extras, node.approvals, [...path, '$approvals'], 'approvals', 0);
      for (const key of keysOf(node)) {
        if (!['id', 'title', 'description', 'messages', 'open', 'say', 'approvals', 'error', 'multiline'].includes(key)) at.visit(extras, get(node, key)!, [...path, key], key, 0);
      }
      const composer: Control = { path: [...path, '$say'], node: isObject(node.say) ? node.say : {}, label: 'Message', indent: '', fields: [] };
      const pane = at.paneFor(path);
      if (isObject(node.say)) {
        const fields = at.fieldsFor(node.say, composer.path);
        const body = fields.find(field => field.name === 'text');
        if (body && pane.body !== body) {
          pane.body = body;
          pane.draft = body.text;
          pane.cursor = Array.from(body.text).length;
        }
        if (node.multiline === true || fields.some(field => field.name !== 'text')) {
          const label = typeof node.say.title === 'string' ? node.say.title : 'Send';
          extras.push({ text: '[ ' + label + ' ]', control: { ...composer, label, fields: fields.filter(field => field !== body) } });
        }
      }
      const conversation = { key: label, path, node, title: typeof node.title === 'string' ? node.title : linkLabel(label), extras, composer, pane };
      rows.push({ path, text: '', conversation });
  },

  group: (node, at) => {
    if (!isList(node) && !isObject(node)) return (tuiPresenter.value as TuiRenderer)(node, at);
    const { path, label, depth, rows } = at;
    const pad = '  '.repeat(depth);
    const mark = markOf(node);
    const listed = isList(node) || mark === 'list';
      if (path.length) {
        const folded = at.foldedAt(path, listed ? 'lists' : 'groups');
        rows.push({ text: (folded ? '▸ ' : '▾ ') + label, control: { path, node: {}, label, indent: pad, fields: [], folded } });
        if (folded) return;
      }
      const conversation = mark === 'group' ? mainConversation(node as JsonGroup) : undefined;
      let main = rows;
      const members: Row[] = [];
      const visitMember = (child: Json, step: string | number) => {
        const childPath = [...path, step];
        if (isObject(child) && child.$ === 'sidebar') {
          const sidebar = at.sidebar(child, childPath, String(step));
          main.push({ text: '', path: childPath, sidebar });
          main = sidebar.main;
        } else {
          if (conversation?.key === step) {
            const item = conversation.item;
            if (item) at.visit(members, item.node, [...childPath, item.id], item.id, depth);
            return;
          }
          if (members.length && (!path.length || listed)) members.push({ text: '' });
          at.visit(members, child, childPath, String(step).replace(/^\$/, ''), depth + Number(!!label || listed));
        }
      };
      if (listed) (isList(node) ? node : itemsOf(node)).forEach((item, index) => visitMember(item, isObject(item) && typeof item.id === 'string' ? item.id : index));
      else if (mark === 'group') for (const [key, member] of Object.entries(membersOf(node))) visitMember(member, key);
      else {
        // A named part drawn as a group: its own members that hold nodes, its own data but its words, then the app's.
        const object = node as JsonGroup;
        const own = mark === undefined ? undefined : ownMembersOf(mark);
        const holding = (own === undefined || mark === undefined ? undefined : NODE_MEMBERS[mark]) ?? {};
        for (const key of keysOf(object)) {
          const member = get(object, key)!;
          if (own === undefined || !own.includes(key)) visitMember(member, key);
          else if (holding[key] !== undefined) visitMember(member, `$${key}`);
          else if (!['id', 'title', 'description'].includes(key)) visitMember({ $: 'value', value: member }, `$${key}`);
        }
      }
      main.push(...members);
  },

  list: (node, at) => (tuiPresenter.group as TuiRenderer)(node, at),

  value: (node, at) => {
    const { path, label, depth, rows } = at;
    const pad = '  '.repeat(depth);
    rows.push({ path, tone: 'label', styledLength: 2 + Array.from(pad + label).length, text: pad + label + '  ' + display(markOf(node) === 'value' ? heldBy(node) : node) });
  },
};

function rowsOf(tree: JsonGroup, presenter: TuiPresenter, fieldsFor: (node: JsonGroup, path: Path) => Field[], paneFor: (path: Path) => ConversationPane,
  foldedAt: (path: Path, kind: 'lists' | 'groups') => boolean): Row[] {
  const rows: Row[] = [];
  function sidebarOf(child: JsonGroup, path: Path, label: string): Sidebar {
    const content: Row[] = [];
    // What a sidebar holds is a node, its own `value`; its own title heads the region (spec 3.7, 7.6).
    const value = get(child, 'value') ?? null;
    const words = wordsOf(value);
    const valuePath = [...path, '$value'];
    if (words.title !== undefined) content.push({ path: valuePath, tone: 'heading', text: words.title });
    if (markOf(value) === 'list') {
      const items = itemsOf(value).map((item, index) => {
        const itemStep = isObject(item) && typeof item.id === 'string' ? item.id : index;
        const lines: Row[] = [];
        const path = [...valuePath, itemStep];
        const action = sidebarControl(item);
        if (action) visit(lines, action.node, [...path, action.key], action.key, 0);
        else visit(lines, item, path, String(itemStep), 0);
        if (lines[0] && currentSidebarRow(child.current, item)) lines[0].current = true;
        return lines;
      });
      if (child.beside === true) content.push(...items.flat());
      else content.push({ text: '', across: items });
    } else visit(content, value, valuePath, words.title ?? label, 0);
    for (const key of keysOf(child)) {
      if (!['value', 'beside', 'after', 'narrow', 'current'].includes(key)) visit(content, get(child, key)!, [...path, key], key, 0);
    }
    return { narrow: child.narrow === true, beside: child.beside === true, after: child.after === true, content, main: [] };
  }
  function visit(rows: Row[], node: Json, path: Path, named: string, depth: number): void {
    // A value, a group, a list, data and a field are labelled by their own title, or their key (spec 3.7).
    const mark = markOf(node);
    const title = wordsOf(node).title;
    const label = (mark === 'value' || mark === 'group' || mark === 'list' || mark === 'data' || mark === 'field') && title !== undefined ? title : named;
    // A node is drawn by its kind or its part's name, a part this presenter does not know as a group; data as a value.
    const kind = isList(node) ? 'list' : mark === undefined ? 'value' : mark;
    const renderer = presenter[kind] ?? presenter.group as TuiRenderer;
    renderer(node, { path, label, depth, rows, visit, sidebar: sidebarOf, fieldsFor, paneFor, foldedAt });
  }
  visit(rows, tree, [], '', 0);
  return rows;
}

/** Follow the bottom-left corner through the sidebar layout. */
function helpRegion(group: Row[], width: number): Row[] | undefined {
  for (let i = group.length - 1; i >= 0; i--) {
    const row = group[i]!;
    if (row.across) {
      for (const item of row.across) {
        const nested = helpRegion(item, width);
        if (nested) return nested;
      }
    }
    const bar = row.sidebar;
    if (!bar) continue;
    const beside = bar.beside && width >= 7;
    const sideWidth = beside ? sidebarColumns(bar, width) : width;
    const mainInCorner = beside ? bar.after : !bar.after;
    if (mainInCorner) {
      return helpRegion(bar.main, beside ? width - sideWidth - 3 : width) ?? bar.main;
    }
    return helpRegion(bar.content, sideWidth) ?? bar.content;
  }
}

function sidebarColumns(bar: Sidebar, width: number): number {
  return Math.max(1, Math.floor((width - 3) * (bar.narrow ? .2 : .4)));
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
  private regions: FocusPane[] = [];
  private region = 0;
  private readonly horizontal = new Map<Control, Control[]>();
  private readonly conversationOf = new Map<Control, Tab>();
  private get active(): Tab | undefined { return this.selected && this.conversationOf.get(this.selected); }
  private composing = false;
  private readonly panes = new Map<string, ConversationPane>();
  private readonly offsets = new Map<string, number>();
  private readonly anchors = new Map<string, { key: string; gap: number }>();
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
  private readonly presenter: TuiPresenter;

  constructor(app: SessionApp<Context>, context: Context, redraw: () => void, presenter: TuiPresenter, collapsed?: CollapseMode) {
    if (presenter === undefined) throw new Error('Give a presenter, such as tuiPresenter.');
    this.presenter = presenter;
    this.initialFold = collapsed;
    this.app = app;
    this.context = context;
    this.redraw = redraw;
  }

  get inConversation(): boolean { return !!this.active; }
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
    this.regions = []; this.region = 0; this.composing = false;
    this.offsets.clear(); this.anchors.clear(); this.scrollRegion = '';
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
        this.regions = []; this.composing = false;
        this.rows = []; this.edit = undefined; this.confirming = false; this.selected = undefined; this.message = answer.sentence;
      }
      this.redraw();
    }, error => { if (generation === this.generation) this.report(following(address, error)); });
    if (generation !== this.generation) { stop(); return; }
    this.stop = stop;
    watching = true;
    if (moved && moved !== address) await this.open(moved);
  }

  private buildRows(tree: JsonGroup): void {
    const previous = this.selected;
    const wasComposer = !!previous && this.active?.composer === previous;
    this.rows = rowsOf(tree, this.presenter, (node, path) => this.fieldsFor(node, path), path => {
      const key = JSON.stringify([this.address, path]);
      let pane = this.panes.get(key);
      if (!pane) { pane = new ConversationPane(); this.panes.set(key, pane); }
      return pane;
    }, (path, kind) => this.folds.get(JSON.stringify([this.address, path])) ?? (this.initialFold === 'all' || this.initialFold === kind));
    this.indexPanes();
    const controls = this.controls();
    const current = controls.find(item => id(item) === id(previous) && (this.conversationOf.get(item)?.composer === item) === wasComposer);
    if (!current || !previous || !same(previous.node, current.node)) {
      if (this.edit || this.confirming) this.message = 'This action changed. Choose it again.';
      this.edit = undefined;
      this.confirming = false;
      this.column = -1;
    }
    if (!current) this.composing = false;
    this.region = Math.max(0, Math.min(this.region, this.regions.length - 1));
    this.selected = current ?? this.regions[this.region]?.controls[0];
    if (this.selected) this.region = this.regions.findIndex(pane => pane.controls.includes(this.selected!));
  }

  close(): void {
    this.running = false; this.generation++; this.stop?.(); this.stop = undefined;
    this.redraw();
  }

  private indexPanes(): void {
    this.regions = [];
    this.horizontal.clear();
    this.conversationOf.clear();
    const visit = (rows: Row[], pane: FocusPane, conversation?: Tab, across?: Control[]) => {
      const register = () => {
        if (!this.regions.includes(pane)) this.regions.push(pane);
      };
      const add = (control: Control) => {
        register();
        pane.controls.push(control);
        if (conversation) this.conversationOf.set(control, conversation);
        if (across) { across.push(control); this.horizontal.set(control, across); }
      };
      for (const row of rows) {
        if (row.sidebar) {
          const side: FocusPane = { controls: [] };
          if (row.sidebar.after) visit(row.sidebar.main, pane);
          visit(row.sidebar.content, side);
          if (!this.regions.includes(side)) this.regions.push(side);
          if (!row.sidebar.after) visit(row.sidebar.main, pane);
        } else if (row.across) {
          const band: Control[] = [];
          for (const item of row.across) visit(item, pane, conversation, band);
        } else if (row.conversation) {
          const region = pane.conversation ? { controls: [], conversation: row.conversation } : pane;
          region.conversation = row.conversation;
          visit(row.conversation.extras, region, row.conversation);
          if (!this.regions.includes(region)) this.regions.push(region);
          region.controls.push(row.conversation.composer);
          this.conversationOf.set(row.conversation.composer, row.conversation);
        } else if (row.control) add(row.control);
        else if (row.text) register();
      }
    };
    visit(this.rows, { controls: [] });
  }

  private controls(): Control[] { return this.regions.flatMap(pane => pane.controls); }

  private focusPane(index: number): void {
    const pane = this.regions[index];
    if (!pane) return;
    this.edit = undefined;
    this.composing = false;
    this.region = index;
    this.selected = pane.controls.find(control => this.conversationOf.get(control) === pane.conversation) ?? pane.controls[0];
    this.column = this.selected?.fields.length ? 0 : -1;
    this.follow = true;
    this.message = 'Pane ' + (index + 1) + ' of ' + this.regions.length;
  }

  private cyclePane(delta: number): void {
    const count = this.regions.length;
    if (count) this.focusPane((this.region + delta + count) % count);
  }

  private async sendMessage(tab: Tab, confirmed = false): Promise<void> {
    const say = tab.node.say;
    if (tab.node.open === false || !isObject(say) || say.$ !== 'action' || typeof say.off === 'string') {
      this.message = isObject(say) && typeof say.off === 'string' ? say.off : 'This conversation is read-only.';
      return;
    }
    if (!tab.pane.body) return;
    if (say.effect === 'destroy' && !confirmed) { this.composing = false; this.confirming = true; return; }
    const field = tab.pane.body;
    field.text = tab.pane.draft;
    const fields = this.fieldsFor(say, tab.composer.path);
    if (await this.submit({ ...tab.composer, fields }) && tab.pane.body === field) {
      for (const initial of fieldsOf(say)) {
        const field = fields.find(item => item.name === initial.name);
        if (field) field.text = initial.text;
      }
      tab.pane.draft = field.text; tab.pane.cursor = 0; tab.pane.follow(); this.message = '';
    }
  }

  private moveRow(delta: number, controls = this.controls()): void {
    if (!this.selected || !controls.length) return;
    const index = (controls.indexOf(this.selected) + delta + controls.length) % controls.length;
    this.selected = controls[index]!;
    this.region = this.regions.findIndex(pane => pane.controls.includes(this.selected!));
    this.column = this.selected.fields.length ? 0 : -1;
  }

  private moveAcross(delta: number, tab: boolean): void {
    const row = this.selected;
    if (!row) return;
    const next = (this.column < 0 ? row.fields.length : this.column) + delta;
    if (next >= 0 && next <= row.fields.length) {
      this.column = next === row.fields.length ? -1 : next;
    } else if (tab || this.horizontal.has(row)) {
      this.moveRow(delta, tab ? this.controls() : this.horizontal.get(row));
      if (delta < 0) this.column = -1;
    }
  }

  private async submit(control: Control): Promise<boolean> {
    const input = Object.fromEntries(control.fields.filter(f => f.text !== '' || f.required && f.schema.type === 'string').map(f => {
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
      if (index >= 0 && this.selected && id(this.selected) === id(control)) {
        const field = control.fields[index]!;
        const conversation = this.active;
        if (conversation && field.name === 'text') {
          this.selected = conversation.composer;
          this.column = -1;
        } else if (conversation && id(conversation.composer) === id(control)) {
          this.selected = this.regions[this.region]?.controls.find(item => item.fields.includes(field)) ?? this.selected;
          this.column = this.selected.fields.indexOf(field);
        } else this.column = index;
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
    if (this.active && id(control) === id(this.active.composer)) return this.sendMessage(this.active);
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
      } else if ((key.name === 'cycle' || key.pane !== undefined) && !this.help && !this.confirming) {
        if (key.pane !== undefined) this.focusPane(key.pane - 1);
        else this.cyclePane(key.shift ? -1 : 1);
      } else if (this.active && (key.name === 'scrollup' || key.name === 'scrolldown') && !this.help && !this.confirming) {
        this.active.pane.scroll(key.name === 'scrollup' ? -1 : 1, false);
      } else if (this.active && !this.confirming && !this.help &&
        (['pageup', 'pagedown'].includes(key.name) || this.composing && ['up', 'down'].includes(key.name))) {
        this.active.pane.scroll(key.name.endsWith('up') ? -1 : 1, key.name.startsWith('page'));
      } else if (this.active && this.composing) {
        if (key.name === 'escape') this.composing = false;
        else if (key.name === 'enter' && this.active.node.multiline === true) this.active.pane.edit({ name: 'newline' });
        else if (key.name === 'enter' || key.name === 'send') await this.sendMessage(this.active);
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
          if (this.active && id(this.selected) === id(this.active.composer)) {
            this.composing = true;
            await this.sendMessage(this.active, true);
          } else await this.submit(this.selected);
        } else if (key.text?.toLowerCase() === 'n' || key.name === 'escape' || key.name === 'enter') this.confirming = false;
      } else if (key.text === 't' || key.text === 'T') this.cyclePane(key.text === 't' ? 1 : -1);
      else if (/^[1-9]$/.test(key.text ?? '')) this.focusPane(Number(key.text) - 1);
      else if (this.active && this.active.composer === this.selected && key.name === 'enter') this.composing = true;
      else if (key.text === 'q') this.close();
      else if (key.text === 'o') { this.location = '/'; this.locationCursor = 1; }
      else if (key.name === 'escape' && this.history.length) await this.open(this.history.pop()!);
      else if (key.name === 'up' || key.name === 'down' || key.text === 'j' || key.text === 'k') {
        const delta = key.name === 'up' || key.text === 'k' ? -1 : 1;
        if (this.selected && this.horizontal.has(this.selected)) this.cyclePane(delta);
        else this.moveRow(delta);
        this.message = '';
      } else if (this.tree && this.selected?.folded !== undefined && !this.horizontal.has(this.selected) &&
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

  /** Sidebars divide the available region in scene order. Selection ranges are merged before terminal colours are applied. */
  frame<T = string>(height: number, width: number, highlight?: (before: string, selected: string, after: string) => T,
    paint?: (line: Line) => T): (string | T)[] {
    if (height <= 3) return ['', clean(this.address), 'H Help'].slice(3 - Math.max(0, height));
    const columns = Math.max(1, width);
    const helpBar = this.help ? undefined : helpRegion(this.rows, columns);
    const status = !helpBar && height > 4 ? [this.help ? '' : clean(this.message)] : [];
    const pageSize = this.pageSize = Math.max(1, height - 2 - Number(!helpBar) - status.length);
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
      const manual = sceneRegion && !this.follow;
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

    const controlLines = (row: Row, control: Control, size: number, inset: string): Line[] => {
      const out: Line[] = [];
      const indent = inset + control.indent;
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

    const conversationLines = (tab: Tab, size: number, paneHeight: number): Line[] => {
      const clip = (text: string) => Array.from(clean(text)).slice(0, size).join('');
      const title = tab.title;
      const focused = !this.confirming && this.location === undefined && this.selected === tab.composer;
      const composer = tab.pane.composer(size, Math.max(1, Math.min(3, paneHeight - 3)), focused, this.active === tab && this.composing);
      const rule = { text: '─'.repeat(size) };
      const extras = rows(tab.extras, size);
      const say = tab.node.say;
      const reason = tab.node.error ?? (tab.node.open === false ? 'This conversation has ended.' :
        isObject(say) ? say.off : 'Read-only');
      if (typeof reason === 'string') extras.push(...wrap(reason, size));
      const extrasRegion = 'extras:' + JSON.stringify(tab.path);
      if (paneHeight <= 2) {
        if (extras.some(line => line.focused)) return viewport(extras, paneHeight, extrasRegion);
        return paneHeight === 1 ? composer : [rule, ...composer];
      }
      const available = paneHeight - composer.length - 1;
      const head = wrap(title, size).slice(0, Math.max(0, available - Math.min(extras.length, 1)));
      const extraHeight = Math.min(extras.length, available - head.length);
      const transcriptHeight = available - head.length - extraHeight;
      const transcript = transcriptHeight ? tab.pane.transcript(tab, size, transcriptHeight) : [];
      return [...head, ...transcript.map(text => ({ text: clip(text) })), ...viewport(extras, extraHeight, extrasRegion), rule, ...composer];
    };

    const joinPanes = (left: Line[], right: Line[], leftWidth: number, separator = ' │ '): Line[] => {
      const offset = leftWidth + separator.length;
      return Array.from({ length: Math.max(left.length, right.length) }, (_, index) => {
        const a = left[index], b = right[index];
        const first = a?.text ?? '';
        const text = first + ' '.repeat(Math.max(0, leftWidth - Array.from(first).length)) + separator + (b?.text ?? '');
        const line: Line = { text, focused: !!(a?.focused || b?.focused) };
        line.spans = [...a?.spans ?? [], ...(b?.spans ?? []).map(span => ({ tone: span.tone, start: offset + span.start, end: offset + span.end }))];
        if (a?.selection) line.selection = a.selection;
        else if (b?.selection) line.selection = { start: offset + b.selection.start, end: offset + b.selection.end };
        return line;
      });
    };

    const blockWidth = (lines: Line[]) => lines.reduce((max, line) => Math.max(max, Array.from(line.text).length), 0);
    const center = (lines: Line[], width: number): Line[] => {
      const offset = Math.floor((width - blockWidth(lines)) / 2);
      if (offset <= 0) return lines;
      return lines.map(line => ({
        ...line, text: ' '.repeat(offset) + line.text,
        ...(line.spans && { spans: line.spans.map(span => ({ ...span, start: span.start + offset, end: span.end + offset })) }),
        ...(line.selection && { selection: { start: line.selection.start + offset, end: line.selection.end + offset } }),
      }));
    };
    const appendHelp = (lines: Line[], height: number, width: number) => {
      while (lines.length < height - 1) lines.push({ text: '' });
      lines.push({ text: 'H Help'.slice(0, width) });
    };

    const rows = (group: Row[], size: number, height = pageSize, fill = false, align: 'left' | 'center' | 'inline' = 'left'): Line[] => {
      const out: Line[] = [];
      const inset = align === 'left' ? '  ' : '';
      for (const row of group) {
        const start = out.length;
        const remaining = Math.max(1, height - start);
        const fillsEnd = fill && row === group[group.length - 1];
        if (row.sidebar) {
          const { beside, after, content, main } = row.sidebar;
          const side = beside && size >= 7;
          const sidebarWidth = side ? sidebarColumns(row.sidebar, size) : size;
          const limit = side ? remaining : Math.max(1, Math.floor(remaining / 2));
          const hasHelp = content === helpBar;
          const contentHeight = Math.max(0, limit - Number(hasHelp));
          const sidebarLines = contentHeight ? rows(content, sidebarWidth, contentHeight, fillsEnd && side, 'center') : [];
          const key = JSON.stringify(row.path);
          const sidebar = viewport(sidebarLines, contentHeight, 'main:sidebar:' + key);
          if (hasHelp) appendHelp(sidebar, side ? limit : sidebar.length + 1, sidebarWidth);
          const sidebarHeight = side ? remaining : sidebar.length;
          const bodyWidth = side ? size - sidebarWidth - 3 : size;
          const divider = !side && sidebar.length && remaining > 2 ? [{ text: '─'.repeat(size) }] : [];
          const bodyHeight = side ? remaining : Math.max(1, remaining - sidebarHeight - divider.length);
          const bodyRows = bodyHeight - Number(main === helpBar);
          const body = bodyRows ? viewport(rows(main, bodyWidth, bodyRows, fillsEnd), bodyRows, 'main:body:' + key) : [];
          if (main === helpBar) appendHelp(body, bodyHeight, bodyWidth);
          if (after && !side) while (body.length < bodyHeight) body.push({ text: '' });
          if (side) out.push(...(after ? joinPanes(body, sidebar, bodyWidth) : joinPanes(sidebar, body, sidebarWidth)));
          else out.push(...(after ? [...body, ...divider, ...sidebar] : [...sidebar, ...divider, ...body]));
        } else if (row.across) {
          let band: Line[] = [];
          let used = 0;
          for (const item of row.across) {
            const lines = rows(item, size, height, false, 'inline');
            const width = blockWidth(lines);
            if (used && used + 1 + width > size) { out.push(...center(band, size)); band = []; used = 0; }
            band = used ? joinPanes(band, lines, used, ' ') : lines;
            used += (used ? 1 : 0) + width;
          }
          out.push(...center(band, size));
        } else if (row.conversation) out.push(...conversationLines(row.conversation, size, fillsEnd ? remaining : Math.min(height, 8)));
        else if (row.control) out.push(...controlLines(row, row.control, size, inset));
        else {
          const text = row.text ? inset + row.text : '';
          const spans = row.tone ? [{ start: 0, end: row.styledLength ?? Array.from(text).length, tone: row.tone }] : [];
          out.push(...wrap(text, size, -1, 0, -1, spans));
        }
        if (row.current) {
          for (const line of out.slice(start)) {
            line.spans = [{ tone: 'current', start: line.text.length - line.text.trimStart().length, end: Array.from(line.text.trimEnd()).length }];
          }
        }
        if (align === 'center' && !row.across && !row.sidebar && !row.conversation) {
          const block = out.splice(start);
          out.push(...center(block, size));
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
      'Below the rule    Enter sends chat or adds a paragraph in multiline conversations.',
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
      '← h / → l         Move along a horizontal bar',
      't / T             Next / previous pane',
      'Ctrl+T / Ctrl+R   Next / previous pane, including while editing',
      '1–9 / Ctrl+1–9    Select a pane. Use plain digits outside editing.',
      'In a conversation Tab visits the fields and Send. Esc leaves the draft.',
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
      const content = this.help ? helpLines(size) : rows(group, size, pageSize, true);
      let notice: Line = { text: Array.from(clean(this.message)).slice(0, size).join('') };
      if (!this.help && (this.confirming || this.location !== undefined)) {
        const chars = Array.from(this.location ?? '');
        chars.splice(this.locationCursor, 0, '│');
        const prompt = this.confirming ? 'This cannot be undone. Confirm? [y/N]' : 'Open address  [' + chars.join('') + ']';
        const promptLines = wrap(prompt, size, 0, Array.from(prompt).length, this.location === undefined ? 0 : 'Open address  ['.length + this.locationCursor);
        if (helpBar) notice = promptLines.find(line => line.focused) ?? promptLines[0]!;
        else content.push(...promptLines);
      }
      const shown = viewport(content, pageSize, this.help ? '' : region);
      while (shown.length < pageSize) shown.push({ text: '' });
      const clip = (text: string): Line => ({ text: Array.from(clean(text)).slice(0, size).join('') });
      const header = clip(this.help ? 'Help' : this.address || 'Open a scene');
      if (helpBar) return [header, notice, ...shown];
      return [header, { text: '' }, ...shown, ...status.map(clip), clip('H Help')];
    };
    const frame = scenePane(this.rows, columns, '');
    return frame.map(line => {
      if (paint) return paint(line);
      const { text, selection } = line;
      if (!selection || !highlight) return text;
      const chars = Array.from(text);
      return highlight(chars.slice(0, selection.start).join(''), chars.slice(selection.start, selection.end).join(''), chars.slice(selection.end).join(''));
    });
  }
}
