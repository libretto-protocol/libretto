/**
 * The terminal, as plain code: a scene's tree printed as lines a person reads, and a line a person types read as what
 * it asks for. It knows nothing of a terminal itself (node/terminal.ts reads the keyboard and writes the screen), and
 * nothing of any app: `terminalPresenter` prints any tree from the tree alone, and an app may give presenters of its
 * own, for a scene or a named part, as on the web.
 *
 * Its ways come from Vili's terminal, where they were worked out with people: a page is printed whole when it opens,
 * and after that only what changed; an action is printed where the tree has it, as the command that takes it,
 * `/items.remove 2`, a row's on the row's line; a row is named by its number as printed or by its `id`; an argument is
 * named, `name="Tea, 250 g"`, but an action with one argument takes it bare; what cannot be done now says why. The
 * terminal's own commands start with `:`, so that they never meet an app's.
 */
import { MARK, memberOf } from '../src/apply.ts';
import { get, isList, isObject, itemsOf, keysOf, markOf, membersOf, partName, stepInto, stepOf } from '../src/json.ts';
import { children } from '../src/path.ts';
import { choicesOf } from './choices.ts';
import { argumentsOf as schemaArguments, linkLabel, valueOf as heldBy, wordsOf } from '../src/presenter.ts';
import type { Json, JsonGroup, Path, Step } from '../src/types.ts';

/** How wide a printed line may be, in characters. */
export const COLUMNS = 66;

/** What a part of the page is, for a terminal that draws in colour. */
export type StyleKind = 'heading' | 'label' | 'link' | 'command' | 'dim' | 'speaker' | 'refusal';
export type Style = (kind: StyleKind, text: string) => string;
const plain: Style = (_kind, text) => text;

/** What a presenter for the terminal is given: one node of a scene, and the ways to print what is under it. */
export type TerminalPresented = {
  /** The scene's address. */
  readonly address: string;
  /** The node's key in what holds it, empty for the scene. */
  readonly key: string;
  /** The node: the scene's whole tree, or anything in it. */
  readonly node: Json | undefined;
  /** Where the node is in the scene's tree. */
  readonly path: Path;
  /** The scene's whole tree. */
  readonly tree: JsonGroup;
  /** How text is drawn in colour, where the screen has colour. */
  readonly style: Style;
  /** How the action at a path is typed, a row by its number: `/items.remove 1`. */
  typed(path: Path): string;
  /** Any node as lines: by its named part's presenter where it has one, and otherwise by the presenter of every scene. */
  draw(key: string, node: Json | undefined, path: Path): string[];
};

/** A presenter for the terminal: a node as lines. */
export type CliRenderer = (presented: TerminalPresented) => string[];
/** A presenter for the command line: a renderer for each kind and named part it draws (see `cliPresenter`). */
export type CliPresenter = { readonly [kindOrPart: string]: CliRenderer };

/** Something a person can type on a page: an action, or a link to open. */
export type Command = {
  /** What is typed after the `/`: the keys on the way down, with no row's `id`. */
  readonly name: string;
  readonly kind: 'act' | 'open';
  /** The steps down to the action or the link, with `null` where a row of a list is named when it is typed. */
  readonly steps: ReadonlyArray<string | null>;
  /** The action as the first row that has it holds it, for an action. */
  readonly action?: JsonGroup;
  /** Why it cannot be done now, where every row that has it says the same. */
  readonly off?: string;
};

/** A line as it asks for something. */
export type Asked =
  | { readonly act: Path; readonly input: JsonGroup; readonly destroy: boolean }
  | { readonly open: string }
  | { readonly own: string; readonly words: readonly string[] }
  | { readonly say: string }
  | { readonly problem: string };

const textOf = (value: Json | undefined): string => {
  if (value === undefined || value === null) return 'none';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
};

const isAction = (node: Json | undefined): node is JsonGroup => isObject(node) && memberOf(node, MARK) === 'action';
const isRows = (list: readonly Json[]): boolean => list.length > 0 && list.every(item => isObject(item) && !isAction(item) && typeof get(item, 'id') === 'string');

/** How many characters a text takes on the screen: what a terminal's colour codes add is not counted. */
const seen = (text: string): number => text.replace(/\x1b\[[0-9;]*m/g, '').length;

/** Words wrapped at a width, each line after the first indented. Never inside a word. */
export function wrap(text: string, indent = '', columns = COLUMNS): string {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    // The paragraph's own indentation is kept, and a word is never broken.
    const lead = /^ */.exec(paragraph)?.[0] ?? '';
    let line = lead;
    for (const word of paragraph.slice(lead.length).split(' ')) {
      if (line.trim() !== '' && seen(line) + 1 + seen(word) > columns) {
        lines.push(line);
        line = indent + word;
      } else line = line.trim() === '' ? line + word : `${line} ${word}`;
    }
    lines.push(line);
  }
  return lines.join('\n');
}

/** A field's label: its own title, or its key (spec 7.3). */
const fieldLabel = (field: JsonGroup, key: string | undefined): string | undefined => {
  const title = get(field, 'title');
  return typeof title === 'string' ? title : key;
};

/** A compact member, with its label when given. A link's command uses its full path even inside a list row. */
function inline(p: TerminalPresented, node: Json | undefined, path: Path, key?: string): string | undefined {
  const mark = markOf(node);
  // A value, a group, a list and data are labelled by their own title, or their key (spec 3.7).
  const label = mark === 'value' || mark === 'group' || mark === 'list' || mark === 'data' ? wordsOf(node).title ?? key : key;
  const lead = label === undefined ? '' : p.style(mark === 'group' || mark === 'list' ? 'heading' : 'label', label) + ': ';
  if (mark === undefined) return lead + textOf(node);
  if (mark === 'value') return lead + textOf(heldBy(node));
  if (mark === 'list') {
    const items = itemsOf(node);
    if (!items.every(item => markOf(item) === 'value')) return undefined;
    return lead + (items.length ? items.map(item => textOf(heldBy(item))).join(', ') : 'none');
  }
  if (mark === 'action') return undefined;
  const name = partName(node);
  const object = node as JsonGroup;
  if (name === 'link') {
    const title = get(object, 'title');
    const label = typeof title === 'string' ? title : linkLabel(key ?? String(path[path.length - 1]));
    return p.style('link', '→ ' + label + ': ' + p.typed(path).replace(/ /g, ' '));
  }
  if (name === 'image') return lead + '[picture: ' + textOf(get(object, 'description')) + ']';
  if (name === 'data') return lead + '[' + textOf(get(object, 'description')) + ']';
  if (name === 'field') {
    const own = fieldLabel(object, key);
    return (own === undefined ? '' : p.style('label', own) + ': ') + textOf(get(object, 'value'));
  }
  if (name !== undefined) return undefined;
  // A group on one line: its members, each a value, a link, a field or an image.
  const members = membersOf(node);
  const parts: string[] = [];
  for (const member of keysOf(members)) {
    const value = get(members, member);
    const kind = markOf(value);
    if (kind !== 'value' && kind !== 'link' && kind !== 'field' && kind !== 'image') return undefined;
    const part = inline(p, value, [...path, member], member);
    if (part === undefined) return undefined;
    parts.push(part);
  }
  return lead + (parts.length ? parts.join(' · ') : 'none');
}

/** How the action or link at a path is typed: its keys joined by `.`, then each row's number in its list. */
export function typedOf(tree: JsonGroup, path: Path): string {
  const names: string[] = [];
  const rows: string[] = [];
  let node: Json | undefined = tree;
  for (const step of path) {
    if (isList(node) || markOf(node) === 'list') {
      const items: readonly Json[] = isList(node) ? node : itemsOf(node);
      const index: number = typeof step === 'number' ? step : items.findIndex((item: Json) => isObject(item) && get(item, 'id') === step);
      rows.push(index >= 0 ? String(index + 1) : String(step));
      node = index >= 0 ? items[index] : undefined;
    } else {
      // A part's own member is typed without its `$`.
      names.push(String(step).replace(/^\$/, ''));
      node = stepInto(node, step);
    }
  }
  return [`/${names.join('.')}`, ...rows].join(' ');
}

/** An action as the line that takes it: how it is typed, with its arguments, what it does, and why it cannot be done now. */
function commandLine(p: TerminalPresented, action: JsonGroup, path: Path, own?: { readonly typed: string; readonly why: string; readonly disabled: boolean }): string {
  const typed = [own?.typed ?? p.typed(path), argumentsOf(action)].filter(part => part !== '').join(' ');
  const description = get(action, 'description');
  const title = get(action, 'title');
  const destroy = get(action, 'effect') === 'destroy';
  const what = `${typeof description === 'string' ? description : typeof title === 'string' ? title : ''}${destroy ? ' It cannot be undone.' : ''}`.trim();
  const off = get(action, 'off');
  const why = own !== undefined ? own.why : typeof off === 'string' ? ` ${p.style('dim', `(not now: ${off})`)}` : '';
  // A command with its arguments is never broken across lines: its spaces are held together while the line is wrapped.
  const rest = [what, why.trim()].filter(part => part !== '').join(' ');
  return wrap(`${p.style((own?.disabled ?? (typeof off === 'string')) ? 'dim' : 'command', typed.replace(/ /g, ' '))}${rest === '' ? '' : `  ${rest}`}`, '    ').replace(/ /g, ' ') + choiceGuide(action);
}

const indented = (lines: readonly string[], by = '  '): string[] => lines.map(line => line === '' ? '' : line.split('\n').map(each => `${by}${each}`).join('\n'));

/** How a conversation is named in `:t`: its path's steps without a leading `$`, each percent-encoded, joined by `.`. */
export const conversationName = (path: Path): string => path.map(step => encodeURIComponent(String(step).replace(/^\$/, '')).replace(/\./g, '%2E')).join('.');

/** A node on one line where it fits: `key: value`, a link, a short row or group. */
const oneLine = (p: TerminalPresented): string[] | undefined => {
  const one = inline(p, p.node, p.path, p.key);
  return one === undefined ? undefined : [wrap(one, '    ').replace(/ /g, ' ')];
};

/** A conversation on the page: its title and the command that opens it. The session prints its messages once it is opened. */
const conversationSummary: CliRenderer = p => [p.style('heading', isObject(p.node) && typeof p.node.title === 'string' ? p.node.title : linkLabel(p.key)) + ' (conversation) · :t ' + conversationName(p.path)];

/**
 * The command-line presenter: a renderer for each kind (`value`, `group`, `list`, `action`, `link`) and named part
 * (`field`, `conversation`, `approval`), each drawing its node as lines from the tree alone. A plain value is `key: value`; a list
 * is numbered, a row on one line where it fits, and its rows' actions are said once under it, each taking a row by its
 * number or id; a group is its members under its key; an action is the command that takes it, where it is. Give it to
 * the session or `mountTerminal`, or spread it and put your own renderer in place of one.
 */
export const cliPresenter: CliPresenter = {
  value: p => oneLine(p) ?? [`${p.key}: ${textOf(p.node ?? null)}`],

  link: p => oneLine(p) ?? [`${p.key}: ${textOf(p.node ?? null)}`],

  action: p => [commandLine(p, p.node as JsonGroup, p.path)],

  field: p => {
    const { key, path } = p;
    const node = p.node as JsonGroup;
    const set = get(node, 'set');
    const label = fieldLabel(node, key) ?? key;
    // A field's value is data, as it is; its `set` is its own member, named with `$` (spec 7.3).
    return [wrap(inline(p, get(node, 'value'), [...path, 'value'], label) ?? label + ': ', '    ').replace(/ /g, ' '), ...(isAction(set) ? indented([commandLine(p, set, [...path, '$set'])]) : [])];
  },

  list: p => {
    const one = oneLine(p);
    if (one !== undefined) return one;
    const { key, path } = p;
    const node = markOf(p.node) === 'list' ? itemsOf(p.node) : isList(p.node) ? p.node : [];
    const out = [p.style('heading', key)];
    const rows = isRows(node);
    // The rows' actions, said once under the list: each name, the first row's action, and the rows that have it.
    const offered = new Map<string, { action: JsonGroup; typed: string; rows: number[]; off: Map<string, number[]> }>();
    node.forEach((item, index) => {
      const number = `${index + 1}. `;
      const id = rows && isObject(item) ? get(item, 'id') as string : index;
      const here = [...path, id];
      if (markOf(item) === 'list') return out.push(...indented(p.draw(number.trimEnd(), item, here)));
      if (markOf(item) === 'value') return out.push(`  ${number}${textOf(heldBy(item))}`);
      if (!isObject(item)) return out.push(`  ${number}${textOf(item)}`);
      if (partName(item) === 'conversation') return out.push(...indented(p.draw(String(id), item, here)));
      if (partName(item) === 'link') return out.push(wrap('  ' + number + inline(p, item, here, key), '     ').replace(/ /g, ' '));
      // A row is a group: its members, its `id` its own (spec 3.4).
      const members = markOf(item) === 'group' ? membersOf(item) : item;
      const names = keysOf(members).filter(name => !(rows && name === 'id'));
      const values: string[] = [];
      for (const name of names) {
        const action = get(members, name);
        if (!isObject(action) || (action.$ !== 'action' && action.$ !== 'link')) { values.push(name); continue; }
        const offerKey = action.$ + ':' + name;
        const said = offered.get(offerKey) ?? { action, typed: p.typed([...here, name]).replace(/ \S+$/, ' <row>'), rows: [], off: new Map<string, number[]>() };
        said.rows.push(index + 1);
        const off = get(action, 'off');
        if (typeof off === 'string') said.off.set(off, [...(said.off.get(off) ?? []), index + 1]);
        offered.set(offerKey, said);
      }
      if (!values.length && names.length) return out.push(rows ? '  ' + number + String(id) : '  ' + number.trimEnd());
      const line = inline(p, { $: 'group', members: Object.fromEntries(values.map(name => [name, get(members, name) as Json])) }, here);
      if (line !== undefined) return out.push(wrap(`  ${number}${line}`, '     ').replace(/ /g, ' '));
      out.push(`  ${number.trimEnd()}`);
      for (const name of values) out.push(...indented(p.draw(name, get(members, name), [...here, name]), '     '));
    });
    if (node.length === 0) out.push(`  ${p.style('dim', 'none')}`);
    if (offered.size > 0) {
      // A space, not an empty line: it reads as blank, and the list stays one block for the session's changes.
      out.push(' ', `  ${p.style('dim', 'For any row, by its number or id:')}`);
      for (const { action, typed, rows: having, off } of offered.values()) {
        const notes: string[] = [];
        if (having.length < node.length) notes.push(`only ${having.length === 1 ? 'row' : 'rows'} ${having.join(', ')}`);
        for (const [reason, numbers] of off) notes.push(numbers.length === having.length ? `not now: ${reason}` : `not now for ${numbers.join(', ')}: ${reason}`);
        const why = notes.length ? ' ' + p.style('dim', '(' + notes.join('; ') + ')') : '';
        const disabled = [...off.values()].reduce((n, group) => n + group.length, 0) === having.length;
        const line = action.$ === 'link' ? p.style('link', '→ ' + typed) + why : commandLine(p, action, path, { typed, why, disabled });
        out.push(...indented([line], '    '));
      }
    }
    return out;
  },

  group: p => {
    const one = oneLine(p);
    if (one !== undefined) return one;
    const { key, path } = p;
    const node = p.node as JsonGroup;
    // A part this presenter does not know is drawn as a group of its members (spec 3.6).
    const members = markOf(node) === 'group' ? membersOf(node) : node;
    const out = [p.style('heading', key)];
    for (const name of keysOf(members)) out.push(...indented(p.draw(name, get(members, name), [...path, members === node ? stepOf(node, name) : name])));
    return out;
  },

  conversation: conversationSummary,

  approval: p => approvalCliRenderer(p),
};

/** Every command a tree offers, in the tree's order: its actions and its links, one command for each list's rows. */
export function commands(tree: JsonGroup): Command[] {
  const found = new Map<string, Command>();
  const offs = new Map<string, Set<string | undefined>>();
  const visit = (node: Json | undefined, names: string[], steps: Array<string | null>): void => {
    if (!isObject(node) && !isList(node)) return;
    // Every item of a list is typed by its number or its id.
    if (isList(node) || markOf(node) === 'list') {
      for (const item of isList(node) ? node : itemsOf(node)) visit(item, names, [...steps, null]);
      return;
    }
    const name = names.join('.');
    const add = (kind: Command['kind'], action?: JsonGroup): void => {
      const off = action === undefined ? undefined : get(action, 'off');
      const seenOffs = offs.get(name) ?? new Set();
      seenOffs.add(typeof off === 'string' ? off : undefined);
      offs.set(name, seenOffs);
      if (!found.has(name)) found.set(name, { name, kind, steps, ...(action === undefined ? {} : { action }) });
    };
    if (isAction(node)) return add('act', node);
    if (partName(node) === 'link') return add('open');
    // A part's own member is typed without its `$`, and named with it.
    for (const [step, child] of children(node)) if (typeof step === 'string') visit(child, [...names, step.replace(/^\$/, '')], [...steps, step]);
  };
  visit(tree, [], []);
  return [...found.values()].map(command => {
    const seenOffs = offs.get(command.name) as Set<string | undefined>;
    const off = seenOffs.size === 1 ? [...seenOffs][0] : undefined;
    return off === undefined ? command : { ...command, off };
  });
}

/** How an argument is typed, from its schema. */
function kindOf(schema: Json | undefined): string {
  if (!isObject(schema)) return '…';
  if (choicesOf(schema.type === 'array' ? schema.items : schema).length) return schema.type === 'array' ? 'choices' : 'choice';
  const type = memberOf(schema, 'type');
  const format = memberOf(schema, 'format');
  if (type === 'string') return typeof format === 'string' ? format : 'text';
  if (type === 'boolean') return 'yes|no';
  if (type === 'array') return 'a,b';
  return typeof type === 'string' ? type : '…';
}

/** An action's arguments as a person types them: `name=<text> [quantity=<integer>]`. */
function argumentsOf(action: JsonGroup | undefined): string {
  const input = action === undefined ? undefined : memberOf(action, 'input');
  if (!isObject(input)) return '';
  const properties = memberOf(input, 'properties');
  const required = memberOf(input, 'required');
  if (!isObject(properties)) return '';
  return Object.keys(properties).map(name => {
    const typed = `${name}=<${kindOf(properties[name])}>`;
    return isList(required) && required.indexOf(name) >= 0 ? typed : `[${typed}]`;
  }).join(' ');
}

function choiceGuide(action: JsonGroup | undefined): string {
  return schemaArguments(action?.input).map(({ name, schema }) => {
    const multiple = schema.type === 'array';
    const options = choicesOf(multiple ? schema.items : schema);
    if (!options.length) return '';
    const menu = options.map(({ label }, i) => (i + 1) + ') ' + label).join(' · ');
    const example = multiple && options.length > 1 && schema.maxItems !== 1 ? '1,' + Math.min(3, options.length) : '1';
    return '\n' + wrap('    ' + name + ': ' + menu + '  (' + name + '=' + example + ')', '      ');
  }).join('');
}

/** Every command of a page as lines, for `:help`: each as typed, a row as `<row>`, what it does, and why it cannot be done now. */
export function commandLines(tree: JsonGroup, style: Style = plain): string[] {
  return commands(tree).map(command => {
    const rows = command.steps.filter(step => step === null).map(() => '<row>').join(' ');
    const typed = [`/${command.name}`, rows, argumentsOf(command.action)].filter(part => part !== '').join(' ');
    let what: string;
    if (command.kind === 'open') what = 'Opens it.';
    else {
      const description = command.action === undefined ? undefined : get(command.action, 'description');
      const destroy = command.action !== undefined && get(command.action, 'effect') === 'destroy';
      what = `${typeof description === 'string' ? description : ''}${destroy ? ' It cannot be undone.' : ''}`.trim();
    }
    const off = command.off === undefined ? '' : ` ${style('dim', `(not now: ${command.off})`)}`;
    return wrap(`  ${style(command.off !== undefined ? 'dim' : command.kind === 'open' ? 'link' : 'command', typed.replace(/ /g, ' '))}  ${what}${off}`, '      ').replace(/ /g, ' ') + choiceGuide(command.action);
  });
}

/** A line's words: split at spaces, a quoted part kept whole. */
export function words(line: string): string[] {
  const found: string[] = [];
  let word = '';
  let quote = '';
  let any = false;
  for (const character of line) {
    if (quote !== '') {
      if (character === quote) quote = '';
      else word += character;
    } else if (character === '"' || character === '\'') {
      quote = character;
      any = true;
    } else if (/\s/.test(character)) {
      if (word !== '' || any) found.push(word);
      word = '';
      any = false;
    } else word += character;
  }
  if (word !== '' || any) found.push(word);
  return found;
}

/** A typed value as its schema takes it. What cannot be read so is given as typed, and the server says why it does not fit. */
export function valueOf(schema: Json | undefined, typed: string): Json {
  if (!isObject(schema)) return typed;
  const type = memberOf(schema, 'type');
  if (type !== 'array') {
    const choices = choicesOf(schema);
    const numbered = /^[1-9]\d*$/.test(typed) ? choices[Number(typed) - 1] : undefined;
    const choice = numbered ?? choices.find(option => option.label === typed || textOf(option.value) === typed);
    if (choice) return choice.value;
  }
  if (type === 'integer' || type === 'number') {
    const number = Number(typed);
    return typed.trim() !== '' && Number.isFinite(number) ? number : typed;
  }
  if (type === 'boolean') {
    const word = typed.toLowerCase();
    return ['yes', 'y', 'true', 'on'].indexOf(word) >= 0 ? true : ['no', 'n', 'false', 'off'].indexOf(word) >= 0 ? false : typed;
  }
  if (type === 'array') {
    const items = memberOf(schema, 'items');
    return typed === '' ? [] : typed.split(',').map(part => valueOf(items, part.trim()));
  }
  if (type === 'object' || (type === undefined && /^[[{]/.test(typed))) {
    try {
      return JSON.parse(typed) as Json;
    } catch {
      return typed;
    }
  }
  return typed;
}

/** A row of a list, named by its number as printed or by its `id`. */
function rowOf(node: Json | undefined, typed: string | undefined): Step | undefined {
  const list = markOf(node) === 'list' ? itemsOf(node) : node;
  if (!isList(list) || typed === undefined) return undefined;
  const number = /^[1-9]\d*$/.test(typed) ? Number(typed) : 0;
  if (!isRows(list)) return number > 0 && number <= list.length ? number - 1 : undefined;
  const byNumber = number > 0 && number <= list.length ? list[number - 1] : undefined;
  const found = isObject(byNumber) ? byNumber : list.find(item => isObject(item) && get(item, 'id') === typed);
  return isObject(found) ? get(found, 'id') as string : undefined;
}

/** What a line typed on a page asks for, read against the tree the page shows. */
export function ask(line: string, tree: JsonGroup): Asked {
  const text = line.trim();
  if (text.startsWith(':')) {
    const [own, ...rest] = words(text.slice(1));
    return { own: own ?? '', words: rest };
  }
  if (!text.startsWith('/')) return { say: text };
  const [first, ...rest] = words(text.slice(1));
  const command = commands(tree).find(each => each.name === first);
  if (command === undefined) return { problem: `There is no command /${first ?? ''} here. :help lists them.` };

  // Down the command's steps, a row taken from the words for each list on the way; then the action's arguments.
  const full: Step[] = [];
  let node: Json | undefined = tree;
  let left = rest;
  for (const step of command.steps) {
    if (step === null) {
      const row = rowOf(node, left[0]);
      const list = full[full.length - 1] ?? 'the list';
      if (row === undefined) return { problem: left[0] === undefined ? `/${command.name} takes a row of ${list}: its number or its id.` : `There is no row ${left[0]} in ${list}.` };
      full.push(row);
      node = stepInto(node, row);
      left = left.slice(1);
    } else {
      full.push(step);
      node = stepInto(node, step);
    }
  }

  if (command.kind === 'open') return isObject(node) && partName(node) === 'link' ? { open: textOf(get(node, 'to')) } : { problem: `/${command.name} names nothing now.` };
  if (!isAction(node)) return { problem: `/${command.name} names nothing now.` };

  const input = memberOf(node, 'input');
  const properties = isObject(input) && isObject(memberOf(input, 'properties')) ? memberOf(input, 'properties') as JsonGroup : {};
  const names = Object.keys(properties);
  const given: { [name: string]: Json } = {};
  const bare: string[] = [];
  for (const word of left) {
    const equals = word.indexOf('=');
    const name = equals > 0 ? word.slice(0, equals) : '';
    if (equals > 0 && names.indexOf(name) >= 0) given[name] = valueOf(properties[name], word.slice(equals + 1));
    else if (equals > 0 && names.length > 0) return { problem: `/${command.name} has no argument ${name}. It takes ${names.join(', ')}.` };
    else bare.push(word);
  }
  if (bare.length > 0) {
    // A bare value is the one argument there is, or else the one required argument not yet given.
    const required = isObject(input) && isList(memberOf(input, 'required')) ? (memberOf(input, 'required') as Json[]).filter(name => typeof name === 'string' && !(name in given)) as string[] : [];
    const one = names.length === 1 ? names[0] : required.length === 1 ? required[0] : undefined;
    if (one === undefined) return { problem: names.length === 0 ? `/${command.name} takes no arguments.` : `Name each argument of /${command.name}: ${argumentsOf(node)}` };
    given[one] = valueOf(properties[one], bare.join(' '));
  }
  return { act: full, input: given, destroy: get(node, 'effect') === 'destroy' };
}

/** The face's own help, with the page's commands. */
export function helpText(tree: JsonGroup | undefined, style: Style = plain): string {
  const own = [
    ['/<command> …', 'Does what the page offers. A row is named by its number or its id, an argument as name=value, quoted where it has a space.'],
    [':open <address>', 'Opens another scene.'],
    [':t [name]', 'Lists conversations or opens one. Type a message and press Enter to send it.'],
    [':back', 'Leaves the conversation, then goes back through scenes.'],
    [':redraw', 'Prints the page whole again.'],
    [':help', 'Prints this.'],
    [':quit', 'Leaves.'],
  ].map(([typed, what]) => wrap(`  ${style('command', typed as string)}  ${what as string}`, '      '));
  const page = tree === undefined ? [] : commandLines(tree, style);
  return [`${style('heading', 'This terminal')}\n${own.join('\n')}`, ...(page.length === 0 ? [] : [`${style('heading', 'This page')}\n${page.join('\n')}`])].join('\n\n');
}

/** A conversation in a terminal: its said messages by who said them, its questions, and the command that says a message. */

const saidText = (value: Json | undefined): string => typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);

/** Who said a message, as the terminal shows it. */
function speakerOf(message: JsonGroup): string {
  if (get(message, 'own') === true) return 'You';
  const speaker = get(message, 'speaker');
  return `${typeof speaker === 'string' ? speaker : 'Notice'}${get(message, 'ai') === true ? ' [AI]' : ''}`;
}

/** A said message of the conversation as a person reads it; a message still being written is left out until it is said. */
export function conversationMessage(message: JsonGroup, style: Style): string {
  const status = get(message, 'status');
  const reason = get(message, 'reason');
  const only = get(message, 'only');
  const after = status === 'failed' || status === 'cut' ? ` ${style('dim', `(${status === 'failed' ? 'it failed' : 'cut off'}${typeof reason === 'string' ? `: ${reason}` : ''})`)}` : '';
  const apart = typeof only === 'string' ? `${style('dim', `(to ${only})`)} ` : '';
  return wrap(`  ${style('speaker', `${speakerOf(message)}>`)} ${apart}${saidText(get(message, 'text'))}${after}`, '      ');
}

export const conversationCliRenderer: CliRenderer = p => {
  const node = isObject(p.node) ? p.node : {};
  const out = [p.style('heading', p.key)];
  const messages = ((get(node, 'messages') as Json[] | undefined) ?? []).filter(isObject);
  const said = messages.filter(message => get(message, 'status') !== 'writing');
  if (said.length === 0) out.push(`  ${p.style('dim', 'Nothing has been said yet.')}`);
  for (const message of said) out.push(conversationMessage(message, p.style));
  if (messages.length > said.length) out.push(`  ${p.style('dim', 'A message is being written.')}`);
  return [...out, ...conversationControls(p)];
};

export const conversationControls: CliRenderer = p => {
  const node = isObject(p.node) ? p.node : {};
  const out: string[] = [];
  const approvals = ((get(node, 'approvals') as Json[] | undefined) ?? []).filter(isObject);
  approvals.forEach((approval, index) => out.push(...p.draw('approval', approval, [...p.path, '$approvals', typeof get(approval, 'id') === 'string' ? get(approval, 'id') as string : index]).map(line => `  ${line}`)));
  const say = get(node, 'say');
  if (get(node, 'open') === false) out.push(`  ${p.style('dim', 'The conversation has ended.')}`);
  else if (isAction(say)) out.push(...p.draw('say', say, [...p.path, '$say']).map(line => `  ${line}`));
  for (const name of keysOf(node).filter(each => ['id', 'messages', 'say', 'approvals', 'open', 'error', 'title', 'description', 'multiline'].indexOf(each) < 0)) out.push(...p.draw(name, get(node, name), [...p.path, name]).map(line => `  ${line}`));
  const error = get(node, 'error');
  if (typeof error === 'string') out.push(`  ${p.style('refusal', error)}`);
  return out;
};

/** An approval in a terminal: what it asks, then each answer as the command that gives it. */

export const approvalCliRenderer: CliRenderer = p => {
  const node = isObject(p.node) ? p.node : {};
  const summary = get(node, 'summary');
  const title = get(node, 'title');
  // Its answers are the app's own members, each a node.
  return [
    `${p.style('heading', '?')} ${typeof title === 'string' ? `${title}: ` : ''}${typeof summary === 'string' ? summary : ''}`,
    ...keysOf(node).filter(name => !['id', 'title', 'description', 'summary'].includes(name)).flatMap(name => p.draw(name, get(node, name), [...p.path, name]).map(line => `  ${line}`)),
  ];
};

/** The presenters of the named parts the terminal draws its own way: a conversation and an approval (spec 7.1 and 7.2). */
