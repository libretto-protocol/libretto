/**
 * The browser face: any Libretto app, drawn for a person from the tree alone, with no framework.
 *
 * The page is the scene's own URL: the server answers a browser that asks for HTML with this face, and the face reads
 * the same URL as JSON. A link moves the page's URL, so the browser's back and forward work. While the page is open,
 * a read is always held, and the page is drawn again when something changes; what a person has typed into a form is
 * kept across those drawings, and checked with the server as it is typed (spec 6.5).
 *
 * It is a part of its own, outside `src`, since it needs the DOM. Nothing else imports it.
 */
import { MARK, memberOf } from '../src/apply.ts';
import { httpSeated, type HttpRequest, type HttpResponse } from '../src/http.ts';
import { get, isList, isObject, keysOf, partName } from '../src/json.ts';
import { Reader } from '../src/reader.ts';
import type { ActAnswer, Json, JsonGroup, Path } from '../src/types.ts';
import { offer } from './webmcp.ts';

type Draft = { [argument: string]: string | boolean | string[] };
type Said = { readonly sentence?: string; readonly issues?: { readonly [argument: string]: string }; readonly good?: string };

const TOKEN = 'libretto-token';
const tokenOf = (): string | undefined => {
  try {
    return localStorage.getItem(TOKEN) ?? undefined;
  } catch {
    return undefined;
  }
};

let unknownSeat = false;
const send = async (request: HttpRequest): Promise<HttpResponse> => {
  const headers: { [name: string]: string } = {};
  for (const [name, value] of Object.entries(request.headers)) if (value !== undefined) headers[name] = value;
  // No cache: a browser holds back a request to a URL while another to it is still waiting, and a read is often held.
  const response = await fetch(request.target, { method: request.method, headers, cache: 'no-store', ...(request.body === undefined ? {} : { body: request.body }) });
  if (response.status === 401) unknownSeat = true;
  return { status: response.status, headers: {}, body: await response.text() };
};

const token = tokenOf();
const reader = new Reader(httpSeated(send, token === undefined ? {} : { authorization: `Bearer ${token}` }), `${location.pathname}${location.search}`);
const drafts = new Map<string, Draft>();
const said = new Map<string, Said>();
const root = document.getElementById('face') as HTMLElement;
let generation = 0;
let refused: string | undefined;
/** The checks waiting to be asked, by action, while a person types. */
const checking = new Map<string, number>();

/** An element with its attributes and its children. */
function h(tag: string, attributes: { [name: string]: string | boolean | undefined } = {}, ...children: Array<Node | string | undefined | false>): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) if (child !== undefined && child !== false) element.append(child);
  return element;
}

const textOf = (value: Json | undefined): string => {
  if (value === undefined || value === null) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
};
const isAction = (node: Json | undefined): node is JsonGroup => isObject(node) && memberOf(node, MARK) === 'action';
const isRows = (list: readonly Json[]): boolean => list.length > 0 && list.every(item => isObject(item) && !isAction(item) && typeof get(item, 'id') === 'string');
const isScalar = (node: Json | undefined): boolean => node === null || node === undefined || typeof node !== 'object';
/** A key as a heading a person reads: `due_date` as "Due date". */
const words = (key: string): string => { const spaced = key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'); return spaced.charAt(0).toUpperCase() + spaced.slice(1); };
const idOf = (path: Path, argument?: string): string => `p-${path.join('\u0001')}${argument === undefined ? '' : `\u0002${argument}`}`.replace(/[^\w-]/g, character => `_${character.charCodeAt(0).toString(16)}`);

/** A value an action gave, as a person reads it: `id: n2`. */
function plainly(value: Json): string {
  if (isObject(value)) return keysOf(value).map(name => `${words(name)}: ${plainly(get(value, name) as Json)}`).join(', ');
  if (isList(value)) return value.map(plainly).join(', ');
  return textOf(value);
}

/** Goes to another scene, as a link does: the page's URL moves with it. */
async function go(address: string, push = true): Promise<void> {
  if (push) history.pushState({}, '', address);
  generation++;
  reader.open(address);
  await load();
}

/** Reads the scene whole, and draws it. */
async function load(): Promise<void> {
  const seen = await reader.read();
  if (reader.address !== `${location.pathname}${location.search}`) history.replaceState({}, '', reader.address);
  refused = seen.refusal?.sentence;
  draw();
}

/** Takes an action, and says what came of it beside the form it was taken from. */
async function act(path: Path, input: JsonGroup, destroy: boolean, title: string): Promise<void> {
  const key = path.join('/');
  if (destroy && !confirm(`${title}: this cannot be undone. Go ahead?`)) return;
  // A check still waiting from typing would answer about arguments already sent: it is called off.
  clearTimeout(checking.get(key));
  let answer: ActAnswer;
  try {
    answer = await reader.act(path, input);
  } catch (error) {
    said.set(key, { sentence: `The server could not be reached: ${error instanceof Error ? error.message : String(error)}` });
    return draw();
  }
  if (!answer.taken) {
    said.set(key, { sentence: answer.sentence, ...(answer.issues === undefined ? {} : { issues: answer.issues }) });
    return draw();
  }
  drafts.delete(key);
  said.set(key, answer.value === undefined ? { good: 'Done.' } : { good: `Done. ${plainly(answer.value)}` });
  if (answer.moved !== undefined) {
    history.pushState({}, '', answer.moved);
    generation++;
    await load();
    return;
  }
  if (reader.tree === undefined || answer.changes === undefined) await reader.read();
  draw();
}

/** Asks the server what an act would be answered with the arguments typed so far, and shows it under the form. */
function check(path: Path, input: JsonGroup): void {
  const key = path.join('/');
  clearTimeout(checking.get(key));
  checking.set(key, window.setTimeout(async () => {
    const answer = await reader.check(path, input);
    if (answer.ok) said.delete(key);
    else said.set(key, { ...(answer.issues === undefined ? { sentence: answer.sentence } : { issues: answer.issues }) });
    draw();
  }, 400));
}

/** The arguments typed into a form, as the action's schema takes them. */
function inputOf(properties: JsonGroup, draft: Draft): JsonGroup {
  const input: { [name: string]: Json } = {};
  for (const [name, typed] of Object.entries(draft)) {
    const schema = properties[name];
    const type = isObject(schema) ? memberOf(schema, 'type') : undefined;
    if (typed === '' || (Array.isArray(typed) && typed.length === 0 && type !== 'array')) continue;
    if (type === 'integer' || type === 'number') input[name] = Number.isFinite(Number(typed)) ? Number(typed) : typed as string;
    else if (type === 'object' && typeof typed === 'string') {
      try { input[name] = JSON.parse(typed) as Json; } catch { input[name] = typed; }
    } else input[name] = typed as Json;
  }
  return input;
}

/** The choices of a schema, each with its value and its words, or undefined where it offers none. */
function choicesOf(schema: Json | undefined): Array<{ value: string; title: string }> | undefined {
  if (!isObject(schema)) return undefined;
  const list = memberOf(schema, 'oneOf') ?? memberOf(schema, 'anyOf') ?? memberOf(schema, 'enum');
  if (!isList(list)) return undefined;
  return list.map(choice => isObject(choice) ? { value: textOf(memberOf(choice, 'const')), title: textOf(memberOf(choice, 'title') ?? memberOf(choice, 'const')) } : { value: textOf(choice), title: textOf(choice) });
}

/** One argument's control, drawn from its schema. */
function control(path: Path, name: string, schema: Json | undefined, required: boolean, draft: Draft, changed: () => void): HTMLElement {
  const id = idOf(path, name);
  const value = draft[name];
  const set = (typed: string | boolean | string[]): void => { draft[name] = typed; changed(); };
  const type = isObject(schema) ? memberOf(schema, 'type') : undefined;
  const format = isObject(schema) ? memberOf(schema, 'format') : undefined;
  const choices = choicesOf(schema);
  if (type === 'array') {
    const items = isObject(schema) ? memberOf(schema, 'items') : undefined;
    const several = choicesOf(items);
    if (several !== undefined) {
      const chosen = Array.isArray(value) ? value : [];
      return h('div', { class: 'choices', id }, ...several.map(choice => {
        const box = h('input', { type: 'checkbox', checked: chosen.indexOf(choice.value) >= 0 }) as HTMLInputElement;
        box.addEventListener('change', () => set(box.checked ? [...chosen, choice.value] : chosen.filter(each => each !== choice.value)));
        return h('label', { class: 'choice' }, box, ` ${choice.title}`);
      }));
    }
  }
  if (choices !== undefined) {
    const select = h('select', { id }, ...(required ? [] : [h('option', { value: '' }, '—')]), ...choices.map(choice => h('option', { value: choice.value, selected: value === choice.value }, choice.title))) as HTMLSelectElement;
    if (value === undefined && required && choices[0] !== undefined) draft[name] = choices[0].value;
    select.addEventListener('change', () => set(select.value));
    return select;
  }
  if (type === 'boolean') {
    const box = h('input', { type: 'checkbox', id, checked: value === true }) as HTMLInputElement;
    box.addEventListener('change', () => set(box.checked));
    return box;
  }
  const long = type === 'object' || type === 'array' || (isObject(schema) && typeof memberOf(schema, 'maxLength') === 'number' && (memberOf(schema, 'maxLength') as number) > 200);
  const inputType = type === 'integer' || type === 'number' ? 'number' : format === 'date' ? 'date' : format === 'email' ? 'email' : format === 'uri' ? 'url' : 'text';
  const field = (long ? h('textarea', { id, rows: '3' }) : h('input', {
    id,
    type: inputType,
    ...(isObject(schema) && typeof memberOf(schema, 'minimum') === 'number' ? { min: String(memberOf(schema, 'minimum')) } : {}),
    ...(isObject(schema) && typeof memberOf(schema, 'maximum') === 'number' ? { max: String(memberOf(schema, 'maximum')) } : {}),
    ...(type === 'integer' ? { step: '1' } : {}),
  })) as HTMLInputElement | HTMLTextAreaElement;
  field.value = typeof value === 'string' ? value : '';
  field.addEventListener('input', () => set(field.value));
  return field;
}

/** An action: a button where it takes nothing, a form where it takes arguments, and why it cannot be done now. */
function action(key: string, node: JsonGroup, path: Path, compact = false): HTMLElement {
  const name = path.join('/');
  const title = typeof get(node, 'title') === 'string' ? get(node, 'title') as string : words(key);
  const description = get(node, 'description');
  const off = get(node, 'off');
  const destroy = get(node, 'effect') === 'destroy';
  const input = get(node, 'input');
  const properties = isObject(input) && isObject(memberOf(input, 'properties')) ? memberOf(input, 'properties') as JsonGroup : {};
  const required = isObject(input) && isList(memberOf(input, 'required')) ? memberOf(input, 'required') as Json[] : [];
  const draft = drafts.get(name) ?? {};
  drafts.set(name, draft);
  const note = said.get(name);
  const names = Object.keys(properties);

  // In a table's row, why an action is off is the button's hint, so that a list of rows does not say it on every row.
  const hint = compact && typeof off === 'string' ? off : typeof description === 'string' ? description : undefined;
  const button = h('button', { type: names.length === 0 ? 'button' : 'submit', class: destroy ? 'danger' : undefined, disabled: typeof off === 'string', title: hint, id: idOf(path) }, title);
  const why = typeof off === 'string' && !compact ? h('p', { class: 'off' }, off) : undefined;
  const result = note?.sentence !== undefined ? h('p', { class: 'refusal', role: 'alert' }, note.sentence) : note?.good !== undefined ? h('p', { class: 'good' }, note.good) : undefined;

  if (names.length === 0) {
    button.addEventListener('click', () => { void act(path, {}, destroy, title); });
    return h('div', { class: 'action' }, button, why, result);
  }
  const changed = (): void => check(path, inputOf(properties, draft));
  const form = h('form', { class: 'form' },
    h('div', { class: 'form-head' }, h('strong', {}, title), typeof description === 'string' ? h('span', { class: 'muted' }, ` ${description}`) : undefined),
    ...names.map(argument => {
      const schema = properties[argument];
      const words_ = isObject(schema) && typeof memberOf(schema, 'title') === 'string' ? memberOf(schema, 'title') as string : words(argument);
      const help = isObject(schema) && typeof memberOf(schema, 'description') === 'string' ? memberOf(schema, 'description') as string : undefined;
      const issue = note?.issues?.[argument];
      return h('div', { class: 'argument' },
        h('label', { for: idOf(path, argument) }, words_, required.indexOf(argument) >= 0 ? undefined : h('span', { class: 'muted' }, ' (optional)')),
        control(path, argument, schema, required.indexOf(argument) >= 0, draft, changed),
        help === undefined ? undefined : h('small', { class: 'muted' }, help),
        issue === undefined ? undefined : h('small', { class: 'issue' }, issue));
    }),
    h('div', { class: 'form-foot' }, button),
    why, result);
  form.addEventListener('submit', event => {
    event.preventDefault();
    void act(path, inputOf(properties, draft), destroy, title);
  });
  return form;
}

/** A talk: its lines as they come, a line still being written shown growing, its questions, and a box to speak in. */
function talk(key: string, node: JsonGroup, path: Path): HTMLElement {
  const lines = (get(node, 'lines') as Json[] | undefined) ?? [];
  const list = h('ol', { class: 'lines', id: idOf(path) }, ...lines.filter(isObject).map(line => {
    const status = get(line, 'status');
    const own = get(line, 'own') === true;
    const speaker = own ? 'You' : typeof get(line, 'speaker') === 'string' ? get(line, 'speaker') as string : undefined;
    const reason = get(line, 'reason');
    const only = get(line, 'only');
    return h('li', { class: `line${own ? ' own' : ''}${speaker === undefined ? ' notice' : ''} ${typeof status === 'string' ? status : ''}` },
      speaker === undefined ? undefined : h('span', { class: 'speaker' }, speaker, get(line, 'ai') === true ? h('span', { class: 'badge' }, 'AI') : undefined),
      typeof only === 'string' ? h('span', { class: 'muted' }, `to ${only} · `) : undefined,
      h('span', { class: 'text' }, textOf(get(line, 'text'))),
      status === 'failed' || status === 'cut' ? h('small', { class: 'issue' }, ` ${status === 'failed' ? 'It failed' : 'Cut off'}${typeof reason === 'string' ? `: ${reason}` : ''}`) : undefined);
  }));
  const cards = (get(node, 'cards') as Json[] | undefined) ?? [];
  const say = get(node, 'say');
  let box: HTMLElement | undefined;
  if (get(node, 'open') === false) box = h('p', { class: 'muted' }, 'This talk has ended.');
  else if (isAction(say)) {
    const sayPath = [...path, 'say'];
    const draft = drafts.get(sayPath.join('/')) ?? {};
    drafts.set(sayPath.join('/'), draft);
    const off = get(say, 'off');
    const field = h('input', { id: idOf(sayPath, 'line'), placeholder: typeof off === 'string' ? off : 'Say something…', disabled: typeof off === 'string', autocomplete: 'off' }) as HTMLInputElement;
    field.value = typeof draft.line === 'string' ? draft.line : '';
    field.addEventListener('input', () => { draft.line = field.value; });
    const note = said.get(sayPath.join('/'));
    box = h('form', { class: 'say' }, field, h('button', { type: 'submit', disabled: typeof off === 'string' }, 'Send'), note?.sentence === undefined ? undefined : h('p', { class: 'refusal' }, note.sentence));
    box.addEventListener('submit', event => {
      event.preventDefault();
      if (field.value.trim() === '') return;
      void act(sayPath, { line: field.value.trim() }, false, 'Say');
    });
  }
  const others = keysOf(node).filter(name => ['lines', 'say', 'cards', 'open', 'error'].indexOf(name) < 0);
  const error = get(node, 'error');
  return h('div', { class: 'talk' },
    lines.length === 0 ? h('p', { class: 'muted' }, 'Nothing has been said yet.') : list,
    typeof error === 'string' ? h('p', { class: 'refusal' }, error) : undefined,
    ...cards.filter(isObject).map((card, index) => h('div', { class: 'card question' }, h('p', {}, textOf(get(card, 'summary'))), ...keysOf(card).filter(name => isAction(get(card, name))).map(name => action(name, get(card, name) as JsonGroup, [...path, 'cards', typeof get(card, 'id') === 'string' ? get(card, 'id') as string : String(index), name])))),
    ...others.map(name => node_(name, get(node, name), [...path, name], 1)),
    box);
}

/** A link: it opens its scene in this page. */
function link(key: string, node: JsonGroup): HTMLElement {
  const to = textOf(get(node, 'to'));
  const label = keysOf(node).filter(name => name !== 'to' && isScalar(get(node, name))).map(name => textOf(get(node, name))).join(' · ');
  const anchor = h('a', { href: to }, label === '' ? words(key) : label);
  anchor.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    void go(to);
  });
  return anchor;
}

/** A value as it reads inline: a scalar, a link, a picture, a field's value. */
function value(key: string, node: Json | undefined, path: Path): Node | string {
  if (isScalar(node)) return textOf(node);
  if (isList(node) && node.every(isScalar)) return node.length === 0 ? '—' : node.map(textOf).join(', ');
  const name = isObject(node) ? partName(node) : undefined;
  if (name === 'link') return link(key, node as JsonGroup);
  if (name === 'image') {
    const src = get(node as JsonGroup, 'src');
    const description = textOf(get(node as JsonGroup, 'description'));
    return typeof src === 'string' ? h('img', { src, alt: description, title: description }) : h('span', { class: 'muted' }, `[${description}]`);
  }
  if (name === 'field') {
    const set = get(node as JsonGroup, 'set');
    return h('span', {}, textOf(get(node as JsonGroup, 'value')), isAction(set) ? action('set', set, [...path, 'set']) : undefined);
  }
  return node_(key, node, path, 1);
}

/** A list: a table where its rows are alike and plain, cards where they are not. */
function list(key: string, node: readonly Json[], path: Path, depth: number): HTMLElement {
  if (node.length === 0) return h('p', { class: 'muted' }, 'None.');
  const rows = isRows(node);
  const plain = rows && node.every(item => keysOf(item as JsonGroup).every(name => {
    const member = get(item as JsonGroup, name);
    return isScalar(member) || isAction(member) || partName(member as Json) === 'link' || (isList(member) && member.every(isScalar));
  }));
  const rowPath = (item: Json, index: number): Path => [...path, rows ? get(item as JsonGroup, 'id') as string : index];
  if (plain) {
    const columns: string[] = [];
    for (const item of node) for (const name of keysOf(item as JsonGroup)) if (name !== 'id' && !isAction(get(item as JsonGroup, name)) && columns.indexOf(name) < 0) columns.push(name);
    const acting = node.some(item => keysOf(item as JsonGroup).some(name => isAction(get(item as JsonGroup, name))));
    return h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ...columns.map(name => h('th', {}, words(name))), acting ? h('th', {}, '') : undefined)),
      h('tbody', {}, ...node.map((item, index) => h('tr', {},
        ...columns.map(name => h('td', {}, value(name, get(item as JsonGroup, name), [...rowPath(item, index), name]))),
        acting ? h('td', { class: 'row-actions' }, ...keysOf(item as JsonGroup).filter(name => isAction(get(item as JsonGroup, name))).map(name => action(name, get(item as JsonGroup, name) as JsonGroup, [...rowPath(item, index), name], true))) : undefined)))));
  }
  return h('ol', { class: 'cards' }, ...node.map((item, index) => h('li', { class: 'card' }, isObject(item) ? group(item, rowPath(item, index), depth + 1, rows) : textOf(item))));
}

/** A group's members: plain values as pairs, then what is larger, then its actions. */
function group(node: JsonGroup, path: Path, depth: number, row = false): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const names = keysOf(node).filter(name => !(row && name === 'id'));
  const pairs = names.filter(name => !isAction(get(node, name)) && (isScalar(get(node, name)) || (isList(get(node, name)) && (get(node, name) as Json[]).every(isScalar)) || ['link', 'image', 'field'].indexOf(partName(get(node, name) as Json) ?? '') >= 0));
  if (pairs.length > 0) fragment.append(h('dl', {}, ...pairs.flatMap(name => [h('dt', {}, words(name)), h('dd', {}, value(name, get(node, name), [...path, name]))])));
  for (const name of names) if (pairs.indexOf(name) < 0 && !isAction(get(node, name))) fragment.append(node_(name, get(node, name), [...path, name], depth));
  const actions = names.filter(name => isAction(get(node, name)));
  if (actions.length > 0) fragment.append(h('div', { class: 'actions' }, ...actions.map(name => action(name, get(node, name) as JsonGroup, [...path, name]))));
  return fragment;
}

/** Any node under its key, as a section of the page. */
function node_(key: string, node: Json | undefined, path: Path, depth: number): HTMLElement {
  const heading = h(depth === 0 ? 'h2' : 'h3', {}, words(key));
  if (isObject(node) && partName(node) === 'talk') return h('section', { class: 'part' }, heading, talk(key, node, path));
  if (isList(node)) return h('section', { class: 'part' }, heading, list(key, node, path, depth));
  if (isObject(node) && !isAction(node)) return h('section', { class: 'part' }, heading, group(node, path, depth + 1));
  return h('div', {}, value(key, node, path));
}

/** The page, drawn whole from the tree, with the focus and what is typed kept where they were. */
function draw(): void {
  const active = document.activeElement as HTMLInputElement | null;
  const focus = active?.id;
  const selection = active !== null && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] as const : undefined;
  const scrolls = [...root.querySelectorAll('.lines')].map(element => element.scrollHeight - element.scrollTop - element.clientHeight < 40);

  const header = h('header', {},
    h('button', { type: 'button', class: 'back', title: 'Back' }, '←'),
    h('code', { class: 'address' }, reader.address),
    reader.busy ? h('span', { class: 'busy' }, 'Working…') : undefined,
    h('button', { type: 'button', class: 'seat' }, tokenOf() === undefined ? 'Sign in' : 'Seat'));
  (header.querySelector('.back') as HTMLElement).addEventListener('click', () => history.back());
  (header.querySelector('.seat') as HTMLElement).addEventListener('click', askSeat);

  let body: Node;
  if (unknownSeat) body = h('div', { class: 'card' }, h('p', {}, 'This app asks who you are.'), h('button', { type: 'button', id: 'sign-in' }, 'Give a token'));
  else if (refused !== undefined) body = h('div', { class: 'card' }, h('p', { class: 'refusal' }, refused));
  else if (reader.tree === undefined) body = h('p', { class: 'muted' }, 'Reading…');
  else {
    const tree = reader.tree;
    const fragment = group(tree, [], 0);
    body = fragment;
  }
  document.title = reader.address;
  root.replaceChildren(header, h('div', { class: 'scene' }, body));
  root.querySelector('#sign-in')?.addEventListener('click', askSeat);

  if (focus !== undefined && focus !== '') {
    const again = document.getElementById(focus) as HTMLInputElement | null;
    if (again !== null) {
      again.focus();
      if (selection !== undefined && 'setSelectionRange' in again && again.type !== 'number' && again.type !== 'date' && again.type !== 'email') try { again.setSelectionRange(selection[0], selection[1]); } catch { /* not every control has a selection */ }
    }
  }
  [...root.querySelectorAll('.lines')].forEach((element, index) => { if (scrolls[index] !== false) element.scrollTop = element.scrollHeight; });
  offer(agentPage, refused !== undefined || unknownSeat);
}

/** The page as an agent in the browser reaches it through WebMCP: what it shows, and the same acts a person makes. */
const agentPage = {
  address: () => reader.address,
  tree: () => reader.tree,
  version: () => reader.version,
  act: async (path: Path, input: JsonGroup, destroy: boolean): Promise<Json> => {
    if (destroy && !confirm('An agent asks to do something that cannot be undone. Let it?')) return { taken: false, sentence: 'The person at the page said no.', code: 'declined' };
    const answer = await reader.act(path, input);
    if (answer.taken && answer.moved !== undefined) {
      history.pushState({}, '', answer.moved);
      generation++;
      await load();
    } else {
      if (answer.taken && (reader.tree === undefined || answer.changes === undefined)) await reader.read();
      draw();
    }
    return answer as unknown as Json;
  },
  open: async (address: string): Promise<Json> => {
    await go(address);
    return refused !== undefined ? { sentence: refused } : { address: reader.address, version: reader.version ?? null, tree: reader.tree ?? null };
  },
};

function askSeat(): void {
  const given = prompt('Your token for this app (sent as Authorization: Bearer). Leave it empty to forget it.', tokenOf() ?? '');
  if (given === null) return;
  try {
    if (given.trim() === '') localStorage.removeItem(TOKEN);
    else localStorage.setItem(TOKEN, given.trim());
  } catch { /* a page that cannot keep it asks again next time */ }
  location.reload();
}

/** Reads the scene again and again, each read held until something changes, and draws what changed. */
async function follow(): Promise<void> {
  for (;;) {
    const mine = generation;
    try {
      if (reader.tree === undefined) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        continue;
      }
      const before = reader.tree;
      await reader.read({ wait: 25 });
      if (mine === generation && reader.tree !== before) draw();
    } catch {
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
}

window.addEventListener('popstate', () => { void go(`${location.pathname}${location.search}`, false); });
void load().then(follow);
