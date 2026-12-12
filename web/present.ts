/**
 * The presenter's core: a tree drawn into an element, knowing nothing of where the tree comes from.
 *
 *     const face = present(element, tree, { presenter: webPresenter, act })
 *     face.update(changes)        a difference (spec 5.2), applied to the tree
 *     face.replace(tree)          a whole new tree
 *
 * Each node is drawn by its kind, and a named part by its name: a value as text, a group as a `dl`, a list as a
 * `ul`, an action as a button (a form where it takes input, its fields from the input's schema), a link as an `a`,
 * and `conversation`, `approval`, `field` and `image` as spec section 7 says them. Every element says what it draws in
 * `data-kind`, for a stylesheet. An action's `off` is shown, its button disabled; a refusal's sentence and `issues` are
 * shown beside it until the action is taken.
 *
 * **Without `act`** the tree is drawn to be read: its actions are shown and cannot be taken.
 *
 * **A presenter** draws each kind and named part: `webPresenter`, which `present` is always given by name, or one's
 * own, often `{...webPresenter, approval: (node, at) => …}`, where `at.draw` draws a child as the presenter does and
 * `webPresenter.approval(node, at)` draws the node as the web presenter would, to wrap it. `root` draws the whole tree.
 *
 * **Updating** draws the tree again and patches the element in place: an element that is still there stays, with what
 * a person typed in it and where the focus is; rows are matched by their `id`. So that nothing is lost in a patch,
 * the face listens on its element alone: an element with `data-act` (a button, or a form whose fields are named by
 * the input's arguments) takes the action at that path, `data-set` sets a field, and `data-to` opens a link. A
 * renderer that draws its own controls uses the same attributes.
 */
import { at as nodeAt } from '../src/path.ts';
import { apply } from '../src/apply.ts';
import { argumentsOf, currentSidebarRow, mainConversation, sidebarControl, linkLabel, schemaOf, valueOf as heldBy, wordsOf, type Schema, type Words } from '../src/presenter.ts';
import { get, isList, isObject, itemsOf, keysOf, kindOf, markOf, membersOf, partName } from '../src/json.ts';
import type { ActAnswer, Change, Json, JsonGroup, Path } from '../src/types.ts';

/** What a renderer is given beside its node. */
export type At = {
  /** Where the node is: its path in the tree, a row's step being its `id`. */
  readonly path: Path;
  /** Its key in the group that holds it, where a group holds it. */
  readonly key: string | undefined;
  /** Draws a child the usual way (or by its own renderer), at `step` under this node, or at the steps of a list. */
  readonly draw: (child: Json, step: string | Path, key?: string) => Node;
  /** Whether actions can be taken: whether the face was given `act`. */
  readonly acts: boolean;
  /** The scene's whole tree, as it is now. */
  readonly tree: JsonGroup;
  /** A link's `href`. */
  readonly href: (to: string) => string;
  /** The last refusal of the action at a path, while it is shown. */
  readonly refusal: (path: Path) => JsonGroup | undefined;
  /** Whether the action at a path is being taken. */
  readonly pending: (path: Path) => boolean;
  /** The node's own title, description and format, where it has them (spec 3.7). Its parent labels it by its title. */
  readonly words: Words;
};

/** A presenter: a renderer for each kind and named part it draws (see `webPresenter`). */
export type Presenter = { readonly [kindOrPart: string]: Renderer };

/** Draws a node: a DOM node, which the face patches into place. */
export type Renderer = (node: Json, at: At) => Node;

export type PresentOptions = {
  /** Takes an action: its path and its arguments. Without it, the tree is drawn to be read. */
  readonly act?: (path: Path, input?: JsonGroup) => Promise<ActAnswer>;
  /** Opens a link's address. Without it, a link is an `a` to `href(to)`, which the page follows. */
  readonly open?: (to: string) => void;
  /** A link's `href`: `#` and its address where it is not given. */
  readonly href?: (to: string) => string;
  /** What draws each kind and named part: `webPresenter`, or a presenter of one's own. */
  readonly presenter: Presenter;
  /** Draws the whole tree. */
  readonly root?: Renderer;
};

export interface Face {
  /** The tree as it is drawn now. */
  readonly tree: JsonGroup;
  /** Applies a difference to the tree, and draws it. It throws where the difference does not apply. */
  update(changes: readonly Change[]): void;
  /** Draws a whole new tree. */
  replace(tree: JsonGroup): void;
  /** Takes the face out of its element. */
  destroy(): void;
}

// ---- Elements ----------------------------------------------------------------------------------------------------

type Attributes = { readonly [name: string]: string | boolean | undefined };

/** An element, its attributes (`false` and undefined left out, `true` as empty), and its children. */
export function h(tag: string, attributes: Attributes = {}, ...children: Array<Node | string | undefined>): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) if (child !== undefined) element.append(child);
  return element;
}

const pathText = (path: Path): string => JSON.stringify(path);
const kindAttribute = (kind: string): Attributes => ({ 'data-kind': kind });

// ---- Patching ----------------------------------------------------------------------------------------------------

const keyIn = (node: Node): string | undefined => node instanceof Element ? node.getAttribute('data-key') ?? undefined : undefined;
const alike = (from: Node, to: Node): boolean =>
  from.nodeType === to.nodeType && (!(from instanceof Element) || (from.tagName === (to as Element).tagName && keyIn(from) === keyIn(to)));
const isControl = (node: Node): node is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
  node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement;

/** Brings `from` to look as `to` does, in place, keeping what a person typed into a control. Both are alike. */
function patch(from: Node, to: Node): void {
  if (!(from instanceof Element)) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return;
  }
  const target = to as Element;
  for (const { name } of [...from.attributes]) if (!target.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...target.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  // A control keeps what was typed, unless it shows a value of the tree (`data-value`) and is not being typed into.
  if (isControl(from) && target.hasAttribute('data-value') && document.activeElement !== from) {
    if (from instanceof HTMLInputElement && from.type === 'checkbox') from.checked = (target as HTMLInputElement).checked;
    else from.value = (target as HTMLInputElement).value;
  }
  const olds = [...from.childNodes];
  const keyed = new Map(olds.filter(each => keyIn(each) !== undefined).map(each => [keyIn(each) as string, each]));
  const plain = olds.filter(each => keyIn(each) === undefined);
  let next = 0;
  const kept: Node[] = [];
  for (const child of [...target.childNodes]) {
    const key = keyIn(child);
    const match = key !== undefined ? keyed.get(key) : plain[next++];
    if (match !== undefined && alike(match, child)) {
      if (key !== undefined) keyed.delete(key);
      patch(match, child);
      kept.push(match);
    } else kept.push(child);
  }
  kept.forEach((node, index) => { if (from.childNodes[index] !== node) from.insertBefore(node, from.childNodes[index] ?? null); });
  while (from.childNodes.length > kept.length) (from.lastChild as ChildNode).remove();
}

// ---- Forms -------------------------------------------------------------------------------------------------------

/** An input for one argument, by its schema: a choice, a checkbox, a number or text. */
function controlOf(name: string, schema: Schema, required: boolean, liveValue?: Json): HTMLElement {
  const type = schema.type;
  const value = liveValue === undefined ? schema.default : liveValue;
  const shown = liveValue === undefined ? {} : { 'data-value': true };
  if (isList(schema.enum)) {
    const select = h('select', { name, 'data-type': typeof schema.enum[0] === 'number' ? 'number' : 'string', required, ...shown });
    if (!required) select.append(h('option', { value: '' }, ''));
    for (const choice of schema.enum) select.append(h('option', { value: String(choice), selected: value !== undefined && choice === value }, String(choice)));
    return select;
  }
  if (type === 'boolean') {
    const box = h('input', { type: 'checkbox', name, 'data-type': 'boolean', ...shown });
    (box as HTMLInputElement).checked = value === true;
    return box;
  }
  if (type === 'number' || type === 'integer') {
    const field = h('input', {
      type: 'number', name, 'data-type': type, required, step: type === 'integer' ? '1' : 'any',
      min: typeof schema.minimum === 'number' ? String(schema.minimum) : undefined,
      max: typeof schema.maximum === 'number' ? String(schema.maximum) : undefined,
      ...shown,
    });
    if (typeof value === 'number') (field as HTMLInputElement).value = String(value);
    return field;
  }
  const field = h('input', { type: 'text', name, 'data-type': 'string', required, ...shown });
  if (typeof value === 'string') (field as HTMLInputElement).defaultValue = value;
  return field;
}

/** What a control holds, as its argument's type; undefined where an optional one is left empty. */
function valueOf(control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): Json | undefined {
  const type = control.getAttribute('data-type');
  if (type === 'boolean') return (control as HTMLInputElement).checked;
  if (control.value === '' && !(control.required && type === 'string') && !(control instanceof HTMLTextAreaElement && control.required)) return undefined;
  return type === 'number' || type === 'integer' ? Number(control.value) : control.value;
}

/** The label of an action: its title, or its key. */
const labelOf = (node: JsonGroup, key: string | undefined): string => typeof node.title === 'string' ? node.title : key ?? '';

/** What was said of an action's last refusal, for one argument. */
const issueOf = (at: At, path: Path, name: string): string | undefined => {
  const issues = at.refusal(path)?.issues;
  return isObject(issues) && typeof issues[name] === 'string' ? issues[name] as string : undefined;
};

/** Why an action is off, and its last refusal. */
const notes = (node: JsonGroup, at: At): Array<HTMLElement | undefined> => [
  typeof node.off === 'string' ? h('small', kindAttribute('off'), node.off) : undefined,
  typeof at.refusal(at.path)?.sentence === 'string' ? h('small', kindAttribute('refusal'), at.refusal(at.path)?.sentence as string) : undefined,
];

/**
 * The web presenter: a renderer for each kind (`value`, `group`, `list`, `action`, `link`) and named part (`conversation`,
 * `approval`, `field`, `image`, `sidebar`, …). Give it to `present` or `mount`, or spread it and put your own renderer in
 * place of one: `{...webPresenter, approval: myApproval}`.
 */
export const webPresenter: Presenter = {
  value: node => {
    const held = heldBy(node);
    return h('span', kindAttribute('value'), held === null ? '—' : String(held));
  },

  group: (node, at) => {
    const group = node as JsonGroup;
    // A part this presenter does not know is drawn as a group of its members (spec 3.6).
    const members = markOf(group) === 'group' ? membersOf(group) : group;
    const conversation = mainConversation(group);
    const list = h('dl', kindAttribute('group'));
    const sidebars: { key: string; node: JsonGroup }[] = [];
    for (const key of keysOf(members)) {
      const child = get(members, key) as Json;
      if (markOf(child) === 'sidebar') {
        sidebars.push({ key, node: child as JsonGroup });
        continue;
      }
      if (conversation?.key === key) {
        const item = conversation.item;
        if (item) list.append(h('div', { 'data-key': pathText([key, item.id]), 'data-member': 'conversation' },
          h('dd', {}, at.draw(item.node, [key, item.id], item.id))));
        continue;
      }
      const kind = kindOf(child);
      const part = partName(child);
      // A member is labelled by its own title, or its key; a link's title is what it shows, so its key labels it.
      const labelled = kind !== 'action' && part !== 'field' && part !== 'conversation' && (part !== 'link' || (isObject(child) && typeof child.title === 'string'));
      const said: Words = part === 'link' ? {} : wordsOf(child);
      const label = labelled ? h('dt', said.description === undefined ? {} : { title: said.description }, said.title ?? key) : undefined;
      list.append(h('div', { 'data-key': key, 'data-member': part ?? kind }, label, h('dd', {}, at.draw(child, key, key))));
    }
    let content = list;
    for (const { key, node } of sidebars.reverse()) {
      const region = h('div', { 'data-kind': 'sidebar-region', 'data-key': key }, at.draw(node, key, key));
      content = h('div', { 'data-kind': 'sidebar-layout', 'data-beside': node.beside === true, 'data-narrow': node.narrow === true },
        ...(node.after === true ? [content, region] : [region, content]));
    }
    return content;
  },

  list: (node, at) => {
    // Plain rows, each an object of values and actions, are a table: a column for each value's key, `id` left out,
    // and the row's actions in its last cell.
    const items = markOf(node) === 'list' ? itemsOf(node) : isList(node) ? node : [];
    const isAct = (member: Json | undefined): boolean => markOf(member) === 'action';
    const plainRow = (item: Json): boolean => markOf(item) === 'group'
      && Object.values(membersOf(item)).every(member => markOf(member) === 'value' || isAct(member));
    if (items.length > 0 && items.every(plainRow)) {
      const rows = items as JsonGroup[];
      const columns: string[] = [];
      for (const row of rows) for (const [key, member] of Object.entries(membersOf(row))) if (!isAct(member) && !columns.includes(key)) columns.push(key);
      // A column is headed by its rows' values' own title, where they have one (spec 3.7).
      const heading = (key: string): Words | undefined => rows.map(row => wordsOf(get(membersOf(row), key))).find(said => said.title !== undefined);
      const acts = rows.some(row => Object.values(membersOf(row)).some(isAct));
      const body = h('tbody');
      rows.forEach((row, index) => {
        const step = typeof row.id === 'string' ? row.id : String(index);
        const members = membersOf(row);
        body.append(h('tr', { 'data-key': step },
          ...columns.map(key => h('td', { 'data-key': key }, at.draw(get(members, key) ?? null, [step, key], key))),
          acts ? h('td', { 'data-kind': 'row-actions' }, ...keysOf(members).filter(key => isAct(get(members, key))).map(key => at.draw(get(members, key) as Json, [step, key], key))) : undefined));
      });
      return h('table', kindAttribute('rows'), h('thead', {}, h('tr', {}, ...columns.map(key => {
        const said = heading(key);
        return h('th', said?.description === undefined ? {} : { title: said.description }, said?.title ?? key);
      }), acts ? h('th', {}) : undefined)), body);
    }
    const list = h('ul', kindAttribute('list'));
    items.forEach((item, index) => {
      const step = isObject(item) && typeof item.id === 'string' ? item.id : String(index);
      list.append(h('li', { 'data-key': step }, at.draw(item, step)));
    });
    return list;
  },

  action: (node, at) => {
    const action = node as JsonGroup;
    const path = pathText(at.path);
    const parent = at.path.at(-1) === '$say' ? nodeAt(at.tree, at.path.slice(0, -1)) : undefined;
    const composer = isObject(parent) && parent.$ === 'conversation';
    const label = labelOf(action, composer ? 'Send' : at.key);
    const off = typeof action.off === 'string' || !at.acts || at.pending(at.path);
    const common = { 'data-act': path, 'data-effect': typeof action.effect === 'string' ? action.effect : undefined, title: typeof action.description === 'string' ? action.description : undefined };
    const args = argumentsOf(action.input);
    if (args.length === 0) {
      return h('span', kindAttribute('action'), h('button', { type: 'button', disabled: off, ...common }, label), ...notes(action, at));
    }
    const form = h('form', { ...kindAttribute('action'), ...common, novalidate: true });
    const fields = h('fieldset', { disabled: off }, h('legend', {}, label));
    for (const { name, schema, required } of args) {
      const issue = issueOf(at, at.path, name);
      fields.append(h('label', { 'data-key': name },
        h('span', {}, typeof schema.title === 'string' ? schema.title : name),
        composer && name === 'text' && schema.type === 'string'
          ? h('textarea', { name, required, rows: '1', 'data-composer': parent.multiline === true ? 'multiline' : 'chat' }, typeof schema.default === 'string' ? schema.default : '')
          : controlOf(name, schema, required),
        issue === undefined ? undefined : h('small', kindAttribute('issue'), issue)));
    }
    fields.append(h('button', { type: 'submit' }, label));
    form.append(fields, ...notes(action, at).filter(each => each !== undefined));
    return form;
  },

  link: (node, at) => {
    const link = node as JsonGroup;
    const to = typeof link.to === 'string' ? link.to : '/';
    return h('a', { ...kindAttribute('link'), href: at.href(to), 'data-to': to, title: typeof link.description === 'string' ? link.description : undefined }, typeof link.title === 'string' ? link.title : linkLabel(at.key ?? ''));
  },

  sidebar: (node, at) => {
    const sidebar = node as JsonGroup;
    // What a sidebar holds is a node; its own title heads the region (spec 3.7, 7.6).
    const value = get(sidebar, 'value') ?? null;
    const said = wordsOf(value);
    const region = h('section', { 'data-kind': 'sidebar', 'data-beside': sidebar.beside === true },
      said.title === undefined ? undefined : h('h3', said.description === undefined ? {} : { title: said.description }, said.title));
    if (markOf(value) === 'list') {
      const items = h('ul');
      itemsOf(value).forEach((item, index) => {
        const step = isObject(item) && typeof item.id === 'string' ? item.id : index;
        const action = sidebarControl(item);
        items.append(h('li', { 'data-key': String(step), 'aria-current': currentSidebarRow(sidebar.current, item) ? 'true' : undefined }, action
          ? at.draw(action.node, ['$value', step, action.key], action.key)
          : at.draw(item, ['$value', step], String(step))));
      });
      region.append(items);
    } else region.append(at.draw(value, '$value', at.key));
    // The app's own members of the sidebar, each a node.
    for (const key of keysOf(sidebar)) {
      if (!['value', 'beside', 'after', 'narrow', 'current'].includes(key)) region.append(at.draw(get(sidebar, key)!, key, key));
    }
    return region;
  },

  conversation: (node, at) => {
    const conversation = node as JsonGroup;
    const section = h('section', kindAttribute('conversation'));
    section.append(h('h3', {}, typeof conversation.title === 'string' ? conversation.title : linkLabel(at.key ?? 'conversation')));
    const messages = h('ol', kindAttribute('messages'));
    for (const message of isList(conversation.messages) ? conversation.messages : []) {
      if (!isObject(message)) continue;
      const status = typeof message.status === 'string' ? message.status : 'said';
      messages.append(h('li', {
        'data-key': typeof message.id === 'string' ? message.id : undefined,
        'data-kind': 'message', 'data-status': status, 'data-own': message.own === true, 'data-ai': message.ai === true,
      },
      typeof message.speaker === 'string' ? h('span', kindAttribute('speaker'), message.speaker) : undefined,
      typeof message.only === 'string' ? h('small', kindAttribute('only'), message.only) : undefined,
      h('span', kindAttribute('text'), typeof message.text === 'string' ? message.text : ''),
      typeof message.reason === 'string' ? h('small', kindAttribute('reason'), message.reason) : undefined));
    }
    if (messages.childElementCount === 0) section.append(h('p', kindAttribute('empty'), 'Nothing has been said yet.'));
    section.append(messages);
    if (typeof conversation.error === 'string') section.append(h('p', kindAttribute('error'), conversation.error));
    if (conversation.open === false) section.append(h('p', kindAttribute('ended'), 'The conversation has ended.'));
    // Its approvals are named in its own list by their `id`; its `say` is its own member, named with `$` (spec 3.8).
    if (isList(conversation.approvals)) {
      const approvals = h('div', kindAttribute('approvals'));
      conversation.approvals.forEach((approval, index) => {
        const step = isObject(approval) && typeof approval.id === 'string' ? approval.id : index;
        approvals.append(h('div', { 'data-key': String(step) }, at.draw(approval, ['$approvals', step], String(step))));
      });
      section.append(approvals);
    }
    const say = get(conversation, 'say');
    if (say !== undefined) section.append(at.draw(say, '$say', 'say'));
    const rest = keysOf(conversation).filter(key => !['id', 'title', 'description', 'messages', 'open', 'say', 'approvals', 'error', 'multiline'].includes(key));
    for (const key of rest) section.append(h('div', { 'data-key': key }, h('span', {}, wordsOf(get(conversation, key)).title ?? key), at.draw(get(conversation, key) as Json, key, key)));
    return section;
  },

  approval: (node, at) => {
    const approval = node as JsonGroup;
    const article = h('article', { ...kindAttribute('approval'), title: typeof approval.description === 'string' ? approval.description : undefined });
    if (typeof approval.title === 'string') article.append(h('h4', {}, approval.title));
    if (typeof approval.summary === 'string') article.append(h('p', kindAttribute('summary'), approval.summary));
    // Its answers are the app's own members, each a node.
    for (const key of keysOf(approval)) if (!['id', 'title', 'description', 'summary'].includes(key)) article.append(at.draw(get(approval, key) as Json, key, key));
    return article;
  },

  field: (node, at) => {
    const field = node as JsonGroup;
    const set = get(field, 'set');
    const action = isObject(set) && kindOf(set) === 'action' ? set : undefined;
    const value = get(field, 'value') ?? null;
    const schema = schemaOf(argumentsOf(action?.input).find(each => each.name === 'value')?.schema) ?? { type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string' };
    const setPath = [...at.path, '$set'];
    const control = controlOf('value', schema, true, value);
    control.setAttribute('data-set', pathText(setPath));
    if (action === undefined || typeof action.off === 'string' || !at.acts) control.setAttribute('disabled', '');
    const issue = issueOf(at, setPath, 'value');
    return h('label', { ...kindAttribute('field'), title: typeof field.description === 'string' ? field.description : undefined },
      h('span', {}, typeof field.title === 'string' ? field.title : at.key ?? ''), control,
      action !== undefined && typeof action.off === 'string' ? h('small', kindAttribute('off'), action.off) : undefined,
      issue === undefined ? undefined : h('small', kindAttribute('issue'), issue));
  },

  image: node => {
    const image = node as JsonGroup;
    const description = typeof image.description === 'string' ? image.description : '';
    return h('figure', kindAttribute('image'),
      typeof image.src === 'string' ? h('img', { src: image.src, alt: description }) : undefined,
      h('figcaption', {}, typeof image.title === 'string' ? h('strong', {}, image.title) : undefined, description));
  },

  // JSON handed on as it is (spec 7.7), which only the app's own renderer draws: this one says what it is.
  data: node => {
    const data = node as JsonGroup;
    return h('p', kindAttribute('data'), typeof data.description === 'string' ? data.description : '');
  },
};

// ---- The face ----------------------------------------------------------------------------------------------------

export function present(element: HTMLElement, given: JsonGroup, options: PresentOptions): Face {
  let tree = given;
  const refusals = new Map<string, JsonGroup>();
  const pending = new Set<string>();
  const acts = options.act !== undefined;
  const href = options.href ?? (to => `#${to}`);


  /** What was said of an action's last refusal. */
  const refusalOf = (path: Path): JsonGroup | undefined => refusals.get(pathText(path));


  /** The usual renderer of a node: by its part's name, else by its kind; an unknown part as a group. */
  const { presenter } = options;
  if (presenter === undefined) throw new Error('Give a presenter, such as webPresenter.');
  const usualOf = (node: Json): Renderer => {
    const part = partName(node);
    if (part !== undefined) return presenter[part] ?? ((child, at) => { const drawn = (presenter.group as Renderer)(child, at); (drawn as HTMLElement).setAttribute('data-part', part); return drawn; });
    const kind = kindOf(node);
    return presenter[kind === 'list' || kind === 'group' || kind === 'action' ? kind : 'value'] as Renderer;
  };

  const drawAt = (node: Json, path: Path, key: string | undefined, renderer?: Renderer): Node => {
    const at: At = {
      path, key, acts, tree, href, words: wordsOf(node),
      draw: (child, step, childKey) => drawAt(child, [...path, ...(typeof step === 'string' ? [step] : step)], childKey),
      refusal: refusalOf,
      pending: given => pending.has(pathText(given)),
    };
    return (renderer ?? usualOf(node))(node, at);
  };

  const render = (): Node => h('div', { 'data-kind': 'scene' }, drawAt(tree, [], undefined, options.root));

  let drawn = render() as HTMLElement;
  element.replaceChildren(drawn);
  const redraw = (): void => {
    const next = render() as HTMLElement;
    if (alike(drawn, next)) patch(drawn, next);
    else { drawn.replaceWith(next); drawn = next; }
  };

  /** Takes an action, holding it as pending, and keeps its refusal to show. */
  const take = async (path: Path, input?: JsonGroup, form?: HTMLFormElement): Promise<void> => {
    if (options.act === undefined) return;
    const key = pathText(path);
    const isComposer = form !== undefined && path.at(-1) === '$say' && partName(nodeAt(tree, path.slice(0, -1)) ?? null) === 'conversation';
    pending.add(key);
    redraw();
    try {
      const answer = await options.act(path, input) as ActAnswer & JsonGroup;
      if (answer.taken === true) {
        refusals.delete(key);
        if (isComposer) form.reset();
      } else refusals.set(key, answer);
    } catch (error) {
      refusals.set(key, { sentence: error instanceof Error ? error.message : String(error) });
    } finally {
      pending.delete(key);
      redraw();
    }
  };
  const pathIn = (text: string | null): Path | undefined => {
    if (text === null) return undefined;
    try {
      const read = JSON.parse(text) as unknown;
      return Array.isArray(read) && read.every(step => typeof step === 'string') ? read as Path : undefined;
    } catch {
      return undefined;
    }
  };

  /**
   * Sends a form of an action. A form is sent on its button and on Enter, never through its own `submit`, which a
   * frame sandboxed without forms (an MCP App's) never fires; the browser's own checks of its fields still run.
   */
  const send = (form: HTMLFormElement): void => {
    const path = pathIn(form.getAttribute('data-act'));
    if (path === undefined || !form.reportValidity()) return;
    const input: { [name: string]: Json } = {};
    for (const control of form.querySelectorAll('input[name], select[name], textarea[name]')) {
      const value = valueOf(control as HTMLInputElement);
      if (value !== undefined) input[(control as HTMLInputElement).name] = value;
    }
    void take(path, input, form);
  };
  const formOf = (target: EventTarget | null): HTMLFormElement | undefined => {
    const form = target instanceof Element ? target.closest('form[data-act]') : null;
    return form instanceof HTMLFormElement && element.contains(form) ? form : undefined;
  };

  const onClick = (event: Event): void => {
    const target = event.target instanceof Element ? event.target : undefined;
    const submit = target?.closest('button[type="submit"]');
    const sent = submit === null || submit === undefined ? undefined : formOf(submit);
    if (sent !== undefined) {
      event.preventDefault();
      return send(sent);
    }
    const button = target?.closest('button[data-act]');
    if (button !== null && button !== undefined && element.contains(button)) {
      const path = pathIn(button.getAttribute('data-act'));
      if (path !== undefined) void take(path);
      return;
    }
    const link = target?.closest('a[data-to]');
    if (link !== null && link !== undefined && options.open !== undefined && element.contains(link)) {
      event.preventDefault();
      options.open(link.getAttribute('data-to') as string);
    }
  };
  // A form sent some other way, such as by `requestSubmit`, where the page may send forms.
  const onSubmit = (event: Event): void => {
    const form = formOf(event.target);
    if (form === undefined) return;
    event.preventDefault();
    send(form);
  };
  const onChange = (event: Event): void => {
    const control = event.target instanceof Element ? event.target.closest('[data-set]') : null;
    const path = pathIn(control?.getAttribute('data-set') ?? null);
    if (control === null || path === undefined || !isControl(control)) return;
    void take(path, { value: valueOf(control) ?? null });
  };
  const composerKey = (event: KeyboardEvent): void => {
    const field = event.target;
    if (event.isComposing || event.key !== 'Enter') return;
    const form = formOf(field);
    if (form === undefined) return;
    // Enter in a one-line field sends its form, as a browser would; in a composer, as the composer says.
    const oneLine = field instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file'].includes(field.type);
    const composer = field instanceof HTMLTextAreaElement && field.dataset.composer !== undefined && field.dataset.composer !== '' && (field.dataset.composer !== 'multiline' || event.ctrlKey);
    if (!oneLine && !composer) return;
    event.preventDefault();
    send(form);
  };
  element.addEventListener('keydown', composerKey);
  element.addEventListener('click', onClick);
  element.addEventListener('submit', onSubmit);
  element.addEventListener('change', onChange);

  return {
    get tree() { return tree; },
    update(changes) {
      const applied = apply(tree, changes);
      if (!applied.ok) throw new Error(applied.sentence);
      tree = applied.value;
      redraw();
    },
    replace(next) {
      tree = next;
      redraw();
    },
    destroy() {
      element.removeEventListener('keydown', composerKey);
      element.removeEventListener('click', onClick);
      element.removeEventListener('submit', onSubmit);
      element.removeEventListener('change', onChange);
      element.replaceChildren();
    },
  };
}
