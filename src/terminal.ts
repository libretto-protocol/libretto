/**
 * A face for a terminal, as plain code: a scene's tree printed as lines a person reads, and a line a person types read
 * as what it asks for. It knows nothing of a terminal itself: `node/terminal.ts` reads the keyboard and writes the
 * screen. It knows nothing of any app either, and draws any tree from the tree alone.
 *
 * Its ways come from Vili's terminal, where they were worked out with people: a page is printed whole when it opens,
 * and after that only what changed; a command is an action's name, `/items.remove 2`; a row is named by its number as
 * printed or by its `id`; an argument is named, `name="Tea, 250 g"`, but an action with one argument takes it bare;
 * what cannot be done now is listed with why; a talk is opened by its name, and a line typed in it with no `/` is
 * said. The face's own commands start with `:`, so that they never meet an app's.
 */
import { MARK, memberOf } from './apply.ts';
import { get, isList, isObject, keysOf, partName } from './json.ts';
import type { Json, JsonGroup, Path } from './types.ts';

/** How wide a printed line may be, in characters. */
export const COLUMNS = 66;

/** What a part of the page is, for a terminal that draws in colour. */
export type StyleKind = 'heading' | 'command' | 'dim' | 'speaker' | 'refusal';
export type Style = (kind: StyleKind, text: string) => string;
const plain: Style = (_kind, text) => text;

/** Something a person can type on a page: an action, a link to open, or a talk to open. */
export type Command = {
  /** What is typed after the `/`: the keys on the way down, with no row's `id`. */
  readonly name: string;
  readonly kind: 'act' | 'open' | 'talk';
  /** The steps down to the action, the link or the talk, with `null` where a row of a list is named when it is typed. */
  readonly steps: ReadonlyArray<string | null>;
  /** The action as the first row that has it holds it, for an action. */
  readonly action?: JsonGroup;
  /** The link as the first row that has it holds it, for a link. */
  readonly link?: JsonGroup;
  /** Why it cannot be done now, where every row that has it says the same. */
  readonly off?: string;
};

/** A line as it asks for something. */
export type Asked =
  | { readonly act: Path; readonly input: JsonGroup; readonly destroy: boolean }
  | { readonly open: string }
  | { readonly talk: Path; readonly name: string }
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

/** The members of a group a page shows, in order: every key but an action, and in a row its `id`. */
const shown = (group: JsonGroup, row: boolean): string[] => keysOf(group).filter(key => !(row && key === 'id') && !isAction(get(group, key)));

/** A value on one line, where it fits on one: a scalar, a link, a picture, a field, or a group of scalars. */
function inline(node: Json | undefined): string | undefined {
  if (node === null || node === undefined || typeof node !== 'object') return textOf(node);
  if (isList(node)) return node.every(item => item === null || typeof item !== 'object') ? (node.length === 0 ? 'none' : node.map(item => textOf(item)).join(', ')) : undefined;
  const name = partName(node);
  if (name === 'link') {
    const title = get(node, 'title');
    const label = typeof title === 'string' ? title : keysOf(node).filter(key => key !== 'to' && key !== 'description').map(key => inline(get(node, key))).filter(text => text !== undefined).join(' · ');
    return `${label === '' ? '' : `${label} `}→ ${textOf(get(node, 'to'))}`;
  }
  if (name === 'image') return `[picture: ${textOf(get(node, 'description'))}]`;
  if (name === 'field') return inline(get(node, 'value'));
  if (name === 'talk') return undefined;
  const keys = shown(node, false);
  if (keys.length === 0) return 'none';
  const parts: string[] = [];
  for (const key of keys) {
    const value = get(node, key);
    if (value !== null && typeof value === 'object' && partName(value) !== 'link' && partName(value) !== 'field' && partName(value) !== 'image') return undefined;
    parts.push(`${key}: ${inline(value) ?? ''}`);
  }
  return parts.join(' · ');
}

/** Who said a line, as the face shows it. */
function speakerOf(line: JsonGroup): string {
  if (get(line, 'own') === true) return 'You';
  const speaker = get(line, 'speaker');
  return `${typeof speaker === 'string' ? speaker : 'Notice'}${get(line, 'ai') === true ? ' [AI]' : ''}`;
}

/** A talk as one card on a page: how many lines, and the last one said. */
function talkCard(talk: JsonGroup): string[] {
  const lines = (get(talk, 'lines') as Json[] | undefined) ?? [];
  const said = lines.filter(line => isObject(line) && get(line, 'status') !== 'writing') as JsonGroup[];
  const last = said[said.length - 1];
  const head = `a talk, ${said.length} ${said.length === 1 ? 'line' : 'lines'}${get(talk, 'open') === false ? ', ended' : ''}${lines.length > said.length ? ', a line being written' : ''}`;
  const cards = (get(talk, 'cards') as Json[] | undefined) ?? [];
  return [head, ...(last === undefined ? [] : [`last: ${speakerOf(last)}: ${textOf(get(last, 'text'))}`]), ...(cards.length === 0 ? [] : [`${cards.length} ${cards.length === 1 ? 'question waits' : 'questions wait'} for your answer`])];
}

/** One node under its key, as lines, at a depth. */
function render(key: string, node: Json | undefined, indent: string, style: Style): string[] {
  const one = inline(node);
  if (one !== undefined) return [wrap(`${indent}${key}: ${one}`, `${indent}    `)];
  if (isObject(node) && partName(node) === 'talk') return [`${indent}${style('heading', key)}: ${talkCard(node).join(`\n${indent}  `)}`];
  if (isList(node)) {
    const out = [`${indent}${style('heading', key)}`];
    const rows = isRows(node);
    node.forEach((item, index) => {
      const number = `${indent}  ${index + 1}. `;
      const line = inline(isObject(item) && rows ? Object.fromEntries(shown(item, true).map(name => [name, get(item, name) as Json])) as JsonGroup : item);
      if (line !== undefined) out.push(wrap(`${number}${line}`, `${indent}     `));
      else if (isObject(item)) {
        out.push(number.trimEnd());
        for (const name of shown(item, rows)) out.push(...render(name, get(item, name), `${indent}     `, style));
      } else out.push(`${number}${textOf(item)}`);
    });
    return out;
  }
  if (isObject(node)) {
    const out = [`${indent}${style('heading', key)}`];
    for (const name of shown(node, false)) out.push(...render(name, get(node, name), `${indent}  `, style));
    return out;
  }
  return [`${indent}${key}: ${textOf(node)}`];
}

/** The page's sections, one for each top-level key that shows anything, as the key and its text. */
export function sections(tree: JsonGroup, style: Style = plain): Array<[string, string]> {
  return shown(tree, false).map(key => [key, render(key, get(tree, key), '', style).join('\n')]);
}

/** Every command a tree offers, in the tree's order: its actions, its links and its talks, one command for each list's rows. */
export function commands(tree: JsonGroup): Command[] {
  const found = new Map<string, Command>();
  const offs = new Map<string, Set<string | undefined>>();
  const visit = (node: Json | undefined, names: string[], steps: Array<string | null>): void => {
    if (!isObject(node) && !isList(node)) return;
    if (isList(node)) {
      if (!isRows(node)) return;
      for (const item of node) visit(item, names, [...steps, null]);
      return;
    }
    const name = names.join('.');
    const add = (kind: Command['kind'], action?: JsonGroup, link?: JsonGroup): void => {
      const off = action === undefined ? undefined : get(action, 'off');
      const seen = offs.get(name) ?? new Set();
      seen.add(typeof off === 'string' ? off : undefined);
      offs.set(name, seen);
      if (!found.has(name)) found.set(name, { name, kind, steps, ...(action === undefined ? {} : { action }), ...(link === undefined ? {} : { link }) });
    };
    if (isAction(node)) return add('act', node);
    const part = partName(node);
    if (part === 'link') return add('open', undefined, node as JsonGroup);
    if (part === 'talk' && names.length > 0) add('talk');
    for (const key of keysOf(node)) visit(get(node, key), [...names, key], [...steps, key]);
  };
  visit(tree, [], []);
  return [...found.values()].map(command => {
    const seen = offs.get(command.name) as Set<string | undefined>;
    const off = seen.size === 1 ? [...seen][0] : undefined;
    return off === undefined ? command : { ...command, off };
  });
}

/** How an argument is typed, from its schema. */
function kindOf(schema: Json | undefined): string {
  if (!isObject(schema)) return '…';
  const items = memberOf(schema, 'items');
  const choices = memberOf(schema, 'enum') ?? memberOf(schema, 'oneOf') ?? (isObject(items) ? memberOf(items, 'enum') ?? memberOf(items, 'anyOf') : undefined);
  if (isList(choices)) {
    const named = choices.map(choice => isObject(choice) ? textOf(memberOf(choice, 'title') ?? memberOf(choice, 'const')) : textOf(choice));
    return `${memberOf(schema, 'type') === 'array' ? 'some of ' : ''}${named.join('|')}`;
  }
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

/** The page's commands as lines: each as typed, what it does, and why it cannot be done now. */
export function commandLines(tree: JsonGroup, style: Style = plain): string[] {
  return commands(tree).map(command => {
    const rows = command.steps.filter(step => step === null).map(() => '<row>').join(' ');
    const typed = [`/${command.name}`, rows, argumentsOf(command.action)].filter(part => part !== '').join(' ');
    let what: string;
    if (command.kind === 'open') {
      const description = command.link === undefined ? undefined : get(command.link, 'description');
      what = typeof description === 'string' ? description : 'Opens it.';
    }
    else if (command.kind === 'talk') what = 'Opens the talk.';
    else {
      const description = command.action === undefined ? undefined : get(command.action, 'description');
      const destroy = command.action !== undefined && get(command.action, 'effect') === 'destroy';
      what = `${typeof description === 'string' ? description : ''}${destroy ? ' It cannot be undone.' : ''}`.trim();
    }
    const off = command.off === undefined ? '' : ` ${style('dim', `(not now: ${command.off})`)}`;
    // A command with its arguments is never broken across lines: its spaces are held together while the line is wrapped.
    return wrap(`  ${style('command', typed.replace(/ /g, '\u00a0'))}  ${what}${off}`, '      ').replace(/\u00a0/g, ' ');
  });
}

/** A page printed whole: its address, its sections a blank line apart, and its commands. */
export function pageText(address: string, tree: JsonGroup, style: Style = plain): string {
  const parts = [style('heading', address), ...sections(tree, style).map(([, text]) => text)];
  const lines = commandLines(tree, style);
  if (lines.length > 0) parts.push(`${style('heading', 'Commands')}\n${lines.join('\n')}`);
  parts.push(style('dim', ':help for help.'));
  return parts.join('\n\n');
}

/** What changed between two printings of a page: each section whose text is new, and the commands where they changed. */
export function changedText(before: JsonGroup, after: JsonGroup, style: Style = plain): string | undefined {
  const was = new Map(sections(before));
  const now = sections(after, style);
  const plainNow = new Map(sections(after));
  const parts = now.filter(([key]) => was.get(key) !== plainNow.get(key)).map(([, text]) => text);
  for (const key of was.keys()) if (!plainNow.has(key)) parts.push(`${key}: gone`);
  if (commandLines(before).join('\n') !== commandLines(after).join('\n')) parts.push(`${style('heading', 'Commands')}\n${commandLines(after, style).join('\n')}`);
  return parts.length === 0 ? undefined : `${style('heading', 'Changed:')}\n${parts.join('\n\n')}`;
}

/** The lines of a talk that are said, each as a person reads it. */
export function talkLines(talk: JsonGroup, style: Style = plain): Array<{ readonly id: string; readonly text: string }> {
  const lines = (get(talk, 'lines') as Json[] | undefined) ?? [];
  const said: Array<{ id: string; text: string }> = [];
  for (const line of lines) {
    if (!isObject(line) || get(line, 'status') === 'writing') continue;
    const status = get(line, 'status');
    const reason = get(line, 'reason');
    const only = get(line, 'only');
    const after = status === 'failed' || status === 'cut' ? ` ${style('dim', `(${status === 'failed' ? 'it failed' : 'cut off'}${typeof reason === 'string' ? `: ${reason}` : ''})`)}` : '';
    const apart = typeof only === 'string' ? `${style('dim', `(to ${only})`)} ` : '';
    said.push({ id: textOf(get(line, 'id')), text: wrap(`${style('speaker', `${speakerOf(line)}>`)} ${apart}${textOf(get(line, 'text'))}${after}`, '    ') });
  }
  return said;
}

/** A talk opened alone: its lines, its questions, and how to speak in it. */
export function talkText(name: string, talk: JsonGroup, style: Style = plain): string {
  const parts = [style('heading', `${name} (a talk)`)];
  const lines = talkLines(talk, style);
  parts.push(lines.length === 0 ? style('dim', 'Nothing has been said yet.') : lines.map(line => line.text).join('\n'));
  const cards = (get(talk, 'cards') as Json[] | undefined) ?? [];
  if (cards.length > 0) parts.push(cards.map((card, index) => `${index + 1}. ${isObject(card) ? textOf(get(card, 'summary')) : ''}`).join('\n'));
  const say = get(talk, 'say');
  const off = isAction(say) ? get(say, 'off') : undefined;
  parts.push(style('dim', get(talk, 'open') === false ? 'The talk has ended. :back goes back.' : !isAction(say) ? 'You cannot speak here. :back goes back.' : typeof off === 'string' ? `You cannot speak now: ${off} :back goes back.` : 'A line with no / is said here. :back goes back.'));
  return parts.join('\n\n');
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
function valueOf(schema: Json | undefined, typed: string): Json {
  if (!isObject(schema)) return typed;
  const type = memberOf(schema, 'type');
  const choices = memberOf(schema, 'oneOf') ?? memberOf(schema, 'enum');
  if (isList(choices) && type !== 'array') {
    const number = /^[1-9]\d*$/.test(typed) ? Number(typed) - 1 : -1;
    const found = choices.find((choice, index) => index === number || (isObject(choice) ? memberOf(choice, 'title') === typed || memberOf(choice, 'const') === typed : textOf(choice) === typed));
    if (found !== undefined) return isObject(found) ? memberOf(found, 'const') ?? typed : found;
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
    const each = isObject(items) ? (isList(memberOf(items, 'anyOf')) ? { ...items, oneOf: memberOf(items, 'anyOf') as Json } : items) : undefined;
    return typed === '' ? [] : typed.split(',').map(part => valueOf(each, part.trim()));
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
function rowOf(list: Json | undefined, typed: string | undefined): string | undefined {
  if (!isList(list) || typed === undefined) return undefined;
  const number = /^[1-9]\d*$/.test(typed) ? Number(typed) : 0;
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
  const full: string[] = [];
  let node: Json | undefined = tree;
  let left = rest;
  for (const step of command.steps) {
    if (step === null) {
      const row = rowOf(node, left[0]);
      const list = full[full.length - 1] ?? 'the list';
      if (row === undefined) return { problem: left[0] === undefined ? `/${command.name} takes a row of ${list}: its number or its id.` : `There is no row ${left[0]} in ${list}.` };
      full.push(row);
      node = isList(node) ? node.find(item => isObject(item) && get(item, 'id') === row) : undefined;
      left = left.slice(1);
    } else {
      full.push(step);
      node = isObject(node) ? get(node, step) : undefined;
    }
  }

  if (command.kind === 'open') return isObject(node) ? { open: textOf(get(node, 'to')) } : { problem: `/${command.name} names nothing now.` };
  if (command.kind === 'talk') return { talk: full, name: command.name };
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
    [':back', 'Goes back to the scene before, or out of a talk.'],
    [':redraw', 'Prints the page whole again.'],
    [':help', 'Prints this.'],
    [':quit', 'Leaves.'],
  ].map(([typed, what]) => wrap(`  ${style('command', typed as string)}  ${what as string}`, '      '));
  const page = tree === undefined ? [] : commandLines(tree, style);
  return [`${style('heading', 'This terminal')}\n${own.join('\n')}`, ...(page.length === 0 ? [] : [`${style('heading', 'This page')}\n${page.join('\n')}`])].join('\n\n');
}

/** What a question for the person needs of the place it is asked in: a way to print, and a way to read one line, undefined where no more will come. */
export type QuestionEdges = {
  readonly say: (text: string) => void;
  readonly line: (prompt: string) => Promise<string | undefined>;
};

/** The person's answer to a question: given, with what they gave, turned down, or set aside without an answer. */
export type Answered = { readonly action: 'accept' | 'decline' | 'cancel'; readonly content?: JsonGroup };

/** The choices of one thing asked for, where it is one of several: from `enum`, or from `oneOf` / `anyOf` of `const` and `title`. */
function choicesOf(schema: JsonGroup): Array<{ readonly value: Json; readonly title: string }> | undefined {
  const listed = Array.isArray(schema.enum) ? schema.enum as Json[] : undefined;
  if (listed !== undefined) return listed.map(value => ({ value, title: String(value) }));
  const each = Array.isArray(schema.oneOf) ? schema.oneOf : Array.isArray(schema.anyOf) ? schema.anyOf : undefined;
  if (each === undefined || !each.every(one => isObject(one) && 'const' in one)) return undefined;
  return (each as JsonGroup[]).map(one => ({ value: one.const as Json, title: typeof one.title === 'string' ? one.title : String(one.const) }));
}

/**
 * A question for the person, asked as lines (bindings/mcp.md section 7a): what is asked, then one line for each thing
 * the answer holds, read by its schema. A question that asks for nothing is a yes or a no. An empty line takes the
 * default or leaves the thing out; `:no` turns the question down, and `:cancel`, or the input ending, sets it aside.
 */
export async function answerQuestion(question: { readonly message: string; readonly requestedSchema: JsonGroup }, edges: QuestionEdges, style: Style = plain): Promise<Answered> {
  const schema = question.requestedSchema;
  const properties = isObject(schema.properties) ? schema.properties : {};
  const names = Object.keys(properties);
  const required = Array.isArray(schema.required) ? schema.required : [];
  edges.say(`${style('heading', 'A question')}\n  ${wrap(question.message, '  ')}`);
  if (names.length === 0) {
    const typed = await edges.line('  Yes or no? ');
    if (typed === undefined || typed.trim() === ':cancel') return { action: 'cancel' };
    return /^y(es)?$/i.test(typed.trim()) ? { action: 'accept', content: {} } : { action: 'decline' };
  }
  edges.say(style('dim', '  An empty line leaves one out. :no turns the question down, :cancel sets it aside.'));
  const content: { [name: string]: Json } = {};
  for (const name of names) {
    const property = isObject(properties[name]) ? properties[name] as JsonGroup : {};
    const items = property.type === 'array' && isObject(property.items) ? property.items : undefined;
    const choices = choicesOf(items ?? property);
    const fallback = property.default as Json | undefined;
    const words = typeof property.title === 'string' ? property.title : name;
    if (typeof property.description === 'string') edges.say(style('dim', wrap(property.description, '  ')));
    if (choices !== undefined) edges.say(choices.map((choice, index) => `  ${style('command', String(index + 1))}  ${choice.title}`).join('\n'));
    const hint = choices !== undefined ? (items !== undefined ? ' (numbers, with commas)' : ' (a number)') : property.type === 'boolean' ? ' (y/n)' : '';
    let settled = false;
    for (let tries = 0; tries < 3 && !settled; tries++) {
      const typed = (await edges.line(`  ${words}${hint}${fallback === undefined ? '' : ` [${String(fallback)}]`}: `))?.trim();
      if (typed === undefined || typed === ':cancel') return { action: 'cancel' };
      if (typed === ':no') return { action: 'decline' };
      if (typed === '') {
        if (fallback !== undefined) content[name] = fallback;
        else if (required.indexOf(name) >= 0) { edges.say(style('refusal', '  This one is needed.')); continue; }
        settled = true;
      } else if (choices !== undefined) {
        const picked = typed.split(',').map(part => part.trim()).filter(part => part !== '').map(part => choices[Number(part) - 1] ?? choices.find(choice => String(choice.value) === part || choice.title === part));
        if (picked.some(choice => choice === undefined) || (items === undefined && picked.length !== 1)) { edges.say(style('refusal', '  Give the number of a choice.')); continue; }
        content[name] = items === undefined ? (picked[0] as { value: Json }).value : picked.map(choice => (choice as { value: Json }).value);
        settled = true;
      } else if (property.type === 'boolean') {
        if (!/^(y(es)?|n(o)?)$/i.test(typed)) { edges.say(style('refusal', '  Yes or no.')); continue; }
        content[name] = /^y/i.test(typed);
        settled = true;
      } else if (property.type === 'number' || property.type === 'integer') {
        const number = Number(typed);
        if (!Number.isFinite(number) || (property.type === 'integer' && !Number.isInteger(number))) { edges.say(style('refusal', property.type === 'integer' ? '  A whole number.' : '  A number.')); continue; }
        content[name] = number;
        settled = true;
      } else {
        content[name] = typed;
        settled = true;
      }
    }
    if (!settled) return { action: 'cancel' };
  }
  return { action: 'accept', content };
}
