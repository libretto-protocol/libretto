/**
 * The browser face: any Libretto app, drawn for a person from the tree alone, with no framework.
 *
 * `mount` puts a face into an element. It reads a scene through the three functions of a server, as any reader does,
 * holds a read while it is open, and draws the scene again when something changes, keeping what a person has typed
 * and where the focus was. A form is checked with the server as it is typed (spec 6.5).
 *
 * **Presenters.** The face draws every scene and part by itself. An app may draw some of them its own way: a
 * presenter is a function given a scene (by its address's template, `/orders/{number}`) or a named part (by its name,
 * `example.gauge`), which answers an element. It is given only the tree and the ways to act in it: whatever it lets a
 * person do is an action of the tree, which every other door has too. `draw` hands any part back to the face.
 *
 * It is a part of its own, outside `src`, since it needs the DOM.
 */
import { MARK, memberOf } from '../src/apply.ts';
import { get, isList, isObject, keysOf, partName } from '../src/json.ts';
import { Reader } from '../src/reader.ts';
import type { ActAnswer, CheckAnswer, Json, JsonGroup, Path, Seated } from '../src/types.ts';
import { offer } from './webmcp.ts';

/** What a presenter is given. */
export type Presented = {
  /** The scene's address, and the values of its template's `{names}`. */
  readonly address: string;
  readonly params: { readonly [name: string]: string };
  /** The node it draws: the scene's whole tree, or the named part. */
  readonly node: JsonGroup;
  /** Where that node is in the scene's tree. */
  readonly path: Path;
  /** The scene's whole tree. */
  readonly tree: JsonGroup;
  /** Whether more is coming (spec 6.4). */
  readonly busy: boolean;
  /** Takes an action of the tree, by its path, and draws what changed. */
  act(path: Path, input?: JsonGroup): Promise<ActAnswer>;
  /** Asks what an act would be answered, and does nothing. */
  check(path: Path, input?: JsonGroup): Promise<CheckAnswer>;
  /** Opens another scene in this face. */
  open(address: string): void;
  /** The face's own drawing of any node: what a presenter does not draw itself. */
  draw(key: string, node: Json, path: Path): Node;
};

export type Presenter = (presented: Presented) => Node;

export type FaceOptions = {
  /** The three functions the face reads and acts through. */
  readonly seated: Seated;
  /** The scene to open first. */
  readonly address: string;
  /** Presenters by a scene's template (starting with `/`) or a named part's name. */
  readonly presenters?: { readonly [target: string]: Presenter };
  /** `true`: the face is the page, and its address is the page's URL, so back and forward work. Otherwise it keeps its own history. */
  readonly page?: boolean;
  /** `true`: the face offers its scene to an agent in the browser through WebMCP, where the browser has it. One face on a page may. */
  readonly agent?: boolean;
  /** What the face does where a request was refused for want of a seat: a button that runs this is shown. */
  readonly askSeat?: () => void;
  /** Whether the server said that it does not know the seat. */
  readonly seatUnknown?: () => boolean;
};

export type Face = {
  /** Opens a scene. */
  open(address: string): Promise<void>;
  /** The reader the face reads through. */
  readonly reader: Reader;
  /** Stops reading. */
  close(): void;
};

type Draft = { [argument: string]: string | boolean | string[] };
type Said = { readonly sentence?: string; readonly issues?: { readonly [argument: string]: string }; readonly good?: string };

/** An element with its attributes and its children. */
export function h(tag: string, attributes: { [name: string]: string | boolean | undefined } = {}, ...children: Array<Node | string | undefined | false>): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) if (child !== undefined && child !== false) element.append(child);
  return element;
}

/**
 * Runs `run` when a form is sent: by its submit button, or by Enter in one of its fields. It does not wait for the
 * form's own `submit` event, which a page in a frame sandboxed without forms never gets, as a host's frame may be.
 */
export function onSend(form: HTMLElement, run: () => void): void {
  const sendable = (): boolean => !(form.querySelector('button[type="submit"]') as HTMLButtonElement | null)?.disabled;
  form.addEventListener('click', event => {
    if ((event.target as HTMLElement).closest('button[type="submit"]') === null) return;
    event.preventDefault();
    run();
  });
  form.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || (event.target as HTMLElement).tagName !== 'INPUT') return;
    event.preventDefault();
    if (sendable()) run();
  });
  form.addEventListener('submit', event => { event.preventDefault(); });
}

/**
 * Asks the person a question of yes or no in the page itself, not with `confirm`, which a frame sandboxed without
 * modals answers no to every time. `yes` is the word on the button that agrees.
 */
export function askPerson(question: string, yes: string): Promise<boolean> {
  return new Promise(resolve => {
    const no = h('button', { type: 'button', class: 'quiet' }, 'Cancel');
    const agree = h('button', { type: 'button', class: 'danger' }, yes);
    const dialog = h('dialog', { class: 'ask' }, h('p', {}, question), h('div', { class: 'ask-buttons' }, no, agree)) as HTMLDialogElement;
    let answered = false;
    const done = (answer: boolean): void => {
      if (answered) return;
      answered = true;
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    no.addEventListener('click', () => { done(false); });
    agree.addEventListener('click', () => { done(true); });
    dialog.addEventListener('close', () => { done(false); });
    document.body.append(dialog);
    dialog.showModal();
    no.focus();
  });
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
export const words = (key: string): string => { const spaced = key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'); return spaced.charAt(0).toUpperCase() + spaced.slice(1); };

/** A value an action gave, as a person reads it: `Id: n2`. */
function plainly(value: Json): string {
  if (isObject(value)) return keysOf(value).map(name => `${words(name)}: ${plainly(get(value, name) as Json)}`).join(', ');
  if (isList(value)) return value.map(plainly).join(', ');
  return textOf(value);
}

/** The values of a template's `{names}` in an address, or undefined where the address is not one of the template's. */
export function matchTemplate(template: string, address: string): { [name: string]: string } | undefined {
  const want = template.split('?')[0]!.split('/');
  const have = address.split('?')[0]!.split('/');
  if (want.length !== have.length) return undefined;
  const params: { [name: string]: string } = {};
  for (let index = 0; index < want.length; index++) {
    const part = want[index] as string;
    const given = have[index] as string;
    if (/^\{\w+\}$/.test(part)) {
      if (given === '') return undefined;
      params[part.slice(1, -1)] = decodeURIComponent(given);
    } else if (part !== given) return undefined;
  }
  return params;
}

let faces = 0;

/** Mounts a face into an element. */
export function mount(root: HTMLElement, options: FaceOptions): Face {
  const instance = `f${faces++}`;
  const reader = new Reader(options.seated, options.address);
  const drafts = new Map<string, Draft>();
  const said = new Map<string, Said>();
  const checking = new Map<string, number>();
  const behind: string[] = [];
  const presenters = options.presenters ?? {};
  let generation = 0;
  let refused: string | undefined;
  let closed = false;
  root.classList.add('libretto-face');

  const idOf = (path: Path, argument?: string): string => `${instance}-${path.join('\u0001')}${argument === undefined ? '' : `\u0002${argument}`}`.replace(/[^\w-]/g, character => `_${character.charCodeAt(0).toString(16)}`);

  /** Goes to another scene, as a link does. */
  async function go(address: string, push = true): Promise<void> {
    if (options.page === true) {
      if (push) history.pushState({}, '', address);
    } else if (push) behind.push(reader.address);
    generation++;
    reader.open(address);
    await load();
  }

  /** Reads the scene whole, and draws it. */
  async function load(): Promise<void> {
    const seen = await reader.read();
    if (options.page === true && reader.address !== `${location.pathname}${location.search}`) history.replaceState({}, '', reader.address);
    refused = seen.refusal?.sentence;
    draw();
  }

  /** Takes an action, and says what came of it beside the form it was taken from. */
  async function act(path: Path, input: JsonGroup, destroy: boolean, title: string, asked = true): Promise<ActAnswer> {
    const key = path.join('/');
    if (destroy && asked && !(await askPerson(`${words(title)}: this cannot be undone. Go ahead?`, words(title)))) return { taken: false, sentence: 'The person at the page said no.', code: 'declined' };
    // A check still waiting from typing would answer about arguments already sent: it is called off.
    clearTimeout(checking.get(key));
    let answer: ActAnswer;
    try {
      answer = await reader.act(path, input);
    } catch (error) {
      said.set(key, { sentence: `The server could not be reached: ${error instanceof Error ? error.message : String(error)}` });
      draw();
      return { taken: false, sentence: 'The server could not be reached.', code: 'broken' };
    }
    if (!answer.taken) {
      said.set(key, { sentence: answer.sentence, ...(answer.issues === undefined ? {} : { issues: answer.issues }) });
      draw();
      return answer;
    }
    drafts.delete(key);
    said.set(key, answer.value === undefined ? { good: 'Done.' } : { good: `Done. ${plainly(answer.value)}` });
    if (answer.moved !== undefined) {
      if (options.page === true) history.pushState({}, '', answer.moved);
      generation++;
      await load();
      return answer;
    }
    if (reader.tree === undefined || answer.changes === undefined) await reader.read();
    draw();
    return answer;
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
      const several = choicesOf(isObject(schema) ? memberOf(schema, 'items') : undefined);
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
        const label = isObject(schema) && typeof memberOf(schema, 'title') === 'string' ? memberOf(schema, 'title') as string : words(argument);
        const help = isObject(schema) && typeof memberOf(schema, 'description') === 'string' ? memberOf(schema, 'description') as string : undefined;
        const issue = note?.issues?.[argument];
        return h('div', { class: 'argument' },
          h('label', { for: idOf(path, argument) }, label, required.indexOf(argument) >= 0 ? undefined : h('span', { class: 'muted' }, ' (optional)')),
          control(path, argument, schema, required.indexOf(argument) >= 0, draft, changed),
          help === undefined ? undefined : h('small', { class: 'muted' }, help),
          issue === undefined ? undefined : h('small', { class: 'issue' }, issue));
      }),
      h('div', { class: 'form-foot' }, button),
      why, result);
    onSend(form, () => { void act(path, inputOf(properties, draft), destroy, title); });
    return form;
  }

  /** A talk: its lines as they come, a line still being written shown growing, its questions, and a box to speak in. */
  function talk(node: JsonGroup, path: Path): HTMLElement {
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
      onSend(box, () => {
        if (field.value.trim() === '') return;
        void act(sayPath, { line: field.value.trim() }, false, 'Say');
      });
    }
    const others = keysOf(node).filter(name => ['lines', 'say', 'cards', 'open', 'error'].indexOf(name) < 0);
    const error = get(node, 'error');
    return h('div', { class: 'talk' },
      lines.length === 0 ? h('p', { class: 'muted' }, 'Nothing has been said yet.') : list,
      typeof error === 'string' ? h('p', { class: 'refusal' }, error) : undefined,
      ...cards.filter(isObject).map((card, index) => drawNode('card', card, [...path, 'cards', typeof get(card, 'id') === 'string' ? get(card, 'id') as string : index], 1)),
      ...others.map(name => drawNode(name, get(node, name), [...path, name], 1)),
      box);
  }

  /** A link: it opens its scene in this face. */
  function link(key: string, node: JsonGroup): HTMLElement {
    const to = textOf(get(node, 'to'));
    // Its title, where it has one (spec 7.5); else what else it holds, as before; else its key.
    const title = get(node, 'title');
    const description = get(node, 'description');
    const label = typeof title === 'string' ? title : keysOf(node).filter(name => name !== 'to' && name !== 'description' && isScalar(get(node, name))).map(name => textOf(get(node, name))).join(' · ');
    const anchor = h('a', { href: options.page === true ? to : `#${to}`, ...(typeof description === 'string' ? { title: description } : {}) }, label === '' ? words(key) : label);
    anchor.addEventListener('click', event => {
      if (options.page === true && (event.metaKey || event.ctrlKey || event.shiftKey)) return;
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
      return h('span', { class: 'field' }, textOf(get(node as JsonGroup, 'value')), isAction(set) ? action('set', set, [...path, 'set']) : undefined);
    }
    return drawNode(key, node, path, 1);
  }

  /** A list: a table where its rows are alike and plain, cards where they are not. */
  function list(node: readonly Json[], path: Path, depth: number): HTMLElement {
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
    return h('ol', { class: 'cards' }, ...node.map((item, index) => h('li', { class: 'card' }, isObject(item) ? drawGroup(item, rowPath(item, index), depth + 1, rows) : textOf(item))));
  }

  /** A group's members: plain values as pairs, then what is larger, then its actions. */
  function drawGroup(node: JsonGroup, path: Path, depth: number, row = false): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const names = keysOf(node).filter(name => !(row && name === 'id'));
    const inline = (name: string): boolean => {
      const member = get(node, name);
      const part = isObject(member) ? partName(member) : undefined;
      return !isAction(member) && (part === undefined || presenters[part] === undefined) && (isScalar(member) || (isList(member) && member.every(isScalar)) || ['link', 'image', 'field'].indexOf(part ?? '') >= 0);
    };
    const pairs = names.filter(inline);
    if (pairs.length > 0) fragment.append(h('dl', {}, ...pairs.flatMap(name => [h('dt', {}, words(name)), h('dd', {}, value(name, get(node, name), [...path, name]))])));
    for (const name of names) if (pairs.indexOf(name) < 0 && !isAction(get(node, name))) fragment.append(drawNode(name, get(node, name), [...path, name], depth));
    const actions = names.filter(name => isAction(get(node, name)));
    if (actions.length > 0) fragment.append(h('div', { class: 'actions' }, ...actions.map(name => action(name, get(node, name) as JsonGroup, [...path, name]))));
    return fragment;
  }

  /** What a presenter is given for a node. */
  function presented(node: JsonGroup, path: Path, params: { [name: string]: string }): Presented {
    return {
      address: reader.address,
      params,
      node,
      path,
      tree: reader.tree ?? {},
      busy: reader.busy,
      act: (at, input = {}) => {
        const found = at.reduce<Json | undefined>((here, step) => isList(here) ? here.find(item => isObject(item) && get(item, 'id') === step) : isObject(here) ? get(here, step as string) : undefined, reader.tree);
        const destroy = isAction(found) && get(found, 'effect') === 'destroy';
        const title = isAction(found) && typeof get(found, 'title') === 'string' ? get(found, 'title') as string : String(at[at.length - 1] ?? '');
        return act(at, input, destroy, title);
      },
      check: (at, input = {}) => reader.check(at, input),
      open: address => { void go(address); },
      draw: (key, at, where) => drawNode(key, at, where, 1),
    };
  }

  /** Any node under its key: by a presenter where its name has one, and otherwise by the face. */
  function drawNode(key: string, node: Json | undefined, path: Path, depth: number): HTMLElement {
    const part = isObject(node) ? partName(node) : undefined;
    const own = part === undefined ? undefined : presenters[part];
    if (own !== undefined && isObject(node)) return h('div', { class: `part presented ${part}` }, own(presented(node, path, {})));
    const heading = h(depth === 0 ? 'h2' : 'h3', {}, words(key));
    if (isObject(node) && part === 'talk') return h('section', { class: 'part' }, heading, talk(node, path));
    if (isList(node)) return h('section', { class: 'part' }, heading, list(node, path, depth));
    if (isObject(node) && !isAction(node)) return h('section', { class: 'part' }, heading, drawGroup(node, path, depth + 1));
    if (isAction(node)) return action(key, node, path);
    return h('div', {}, value(key, node, path));
  }

  /** The scene's own presenter, where its address fits one's template. */
  function scenePresenter(): { readonly presenter: Presenter; readonly params: { [name: string]: string } } | undefined {
    for (const [target, presenter] of Object.entries(presenters)) {
      if (!target.startsWith('/')) continue;
      const params = matchTemplate(target, reader.address);
      if (params !== undefined) return { presenter, params };
    }
    return undefined;
  }

  /** The face, drawn whole from the tree, with the focus and what is typed kept where they were. */
  function draw(): void {
    if (closed) return;
    const active = document.activeElement as HTMLInputElement | null;
    const focus = active !== null && root.contains(active) ? active.id : undefined;
    const selection = focus !== undefined && active !== null && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] as const : undefined;
    const scrolls = [...root.querySelectorAll('.lines')].map(element => element.scrollHeight - element.scrollTop - element.clientHeight < 40);

    const back = h('button', { type: 'button', class: 'back', title: 'Back' }, '←');
    back.addEventListener('click', () => {
      if (options.page === true) history.back();
      else if (behind.length > 0) void go(behind.pop() as string, false);
    });
    const seatButton = options.askSeat === undefined ? undefined : h('button', { type: 'button', class: 'seat' }, 'Seat');
    seatButton?.addEventListener('click', () => options.askSeat?.());
    const header = h('header', {}, back, h('code', { class: 'address' }, reader.address), reader.busy ? h('span', { class: 'busy' }, 'Working…') : undefined, seatButton);

    let body: Node;
    const unknown = options.seatUnknown?.() === true;
    if (unknown) {
      const give = h('button', { type: 'button' }, 'Say who you are');
      give.addEventListener('click', () => options.askSeat?.());
      body = h('div', { class: 'card' }, h('p', {}, 'This app asks who you are.'), give);
    } else if (refused !== undefined) body = h('div', { class: 'card' }, h('p', { class: 'refusal' }, refused));
    else if (reader.tree === undefined) body = h('p', { class: 'muted' }, 'Reading…');
    else {
      const own = scenePresenter();
      body = own === undefined ? drawGroup(reader.tree, [], 0) : h('div', { class: 'presented scene-presented' }, own.presenter(presented(reader.tree, [], own.params)));
    }
    if (options.page === true) document.title = reader.address;
    root.replaceChildren(header, h('div', { class: 'scene' }, body));

    if (focus !== undefined && focus !== '') {
      const again = document.getElementById(focus) as HTMLInputElement | null;
      if (again !== null) {
        again.focus();
        if (selection !== undefined && 'setSelectionRange' in again && ['number', 'date', 'email', 'checkbox'].indexOf(again.type) < 0) try { again.setSelectionRange(selection[0], selection[1]); } catch { /* not every control has a selection */ }
      }
    }
    [...root.querySelectorAll('.lines')].forEach((element, index) => { if (scrolls[index] !== false) element.scrollTop = element.scrollHeight; });
    if (options.agent === true) offer(agentPage, refused !== undefined || unknown);
  }

  /** The face as an agent in the browser reaches it through WebMCP: what it shows, and the same acts a person makes. */
  const agentPage = {
    address: () => reader.address,
    tree: () => reader.tree,
    version: () => reader.version,
    act: async (path: Path, input: JsonGroup, destroy: boolean): Promise<Json> => {
      if (destroy && !(await askPerson('An agent asks to do something that cannot be undone. Let it?', 'Let it'))) return { taken: false, sentence: 'The person at the page said no.', code: 'declined' };
      return await act(path, input, false, '', false) as unknown as Json;
    },
    open: async (address: string): Promise<Json> => {
      await go(address);
      return refused !== undefined ? { sentence: refused } : { address: reader.address, version: reader.version ?? null, tree: reader.tree ?? null };
    },
  };

  /** Reads the scene again and again, each read held until something changes, and draws what changed. */
  async function follow(): Promise<void> {
    while (!closed) {
      const mine = generation;
      try {
        if (reader.tree === undefined) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }
        const before = reader.tree;
        const started = Date.now();
        await reader.read({ wait: 25 });
        if (mine === generation && reader.tree !== before) draw();
        // A server that holds no read answers at once: look again each second, and no faster (bindings/http.md section 2).
        else if (Date.now() - started < 1000) await new Promise(resolve => setTimeout(resolve, 1000));
      } catch {
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
  }

  if (options.page === true) window.addEventListener('popstate', () => { void go(`${location.pathname}${location.search}`, false); });
  void load().then(follow);
  return { open: address => go(address), reader, close: () => { closed = true; } };
}
