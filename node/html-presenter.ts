import { get, isList, isObject, itemsOf, keysOf, kindOf, markOf, membersOf, partName, same } from '../src/json.ts';
import { at } from '../src/path.ts';
import { argumentsOf, currentSidebarRow, mainConversation, sidebarControl, linkLabel, valueOf, wordsOf, type Schema, type Words } from '../src/presenter.ts';
import type { Json, JsonGroup, Path, Refusal, Whole } from '../src/types.ts';

export type HTMLPage = {
  readonly address: string;
  readonly tree: JsonGroup;
  /** Render the whole scene, or a member with its working links and action forms. */
  render(path?: Path): string;
  /** Escape a value for HTML text or a quoted attribute. */
  escape(value: string): string;
};
/** A whole scene drawn its own way, as an HTML fragment, given the page's tools. */
export type HTMLScene = (page: HTMLPage) => string | Promise<string>;

export const escapeHTML = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const attr = (name: string, value: string | undefined) => value === undefined ? '' : ' ' + name + '="' + escapeHTML(value) + '"';
const stringOf = (value: Json | undefined) => typeof value === 'string' ? value : undefined;
const choiceList = (schema: Schema) => {
  if (isList(schema.enum)) return schema.enum;
  const one = schema.oneOf ?? schema.anyOf;
  return isList(one) && one.every(item => isObject(item) && item.const !== undefined) ? one.map(item => (item as JsonGroup).const!) : undefined;
};
const complex = (schema: Schema) => schema.type === 'object' || schema.type === 'array' || isList(schema.type);
const valueText = (value: Json | undefined) => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);

export type Submission = { path: Path; fields: URLSearchParams; refusal: Refusal };

/** Decode the controls according to the action that is currently present in this seat's tree. */
export function formInput(action: JsonGroup, fields: URLSearchParams): JsonGroup {
  const input: [string, Json][] = [];
  const args = argumentsOf(action.input);
  const allowed = new Set(args.map(arg => 'arg.' + arg.name));
  for (const key of fields.keys()) {
    if (key !== 'action' && key !== 'at' && !allowed.has(key)) throw new Error('Unknown form field: ' + key);
  }
  for (const { name, schema, required } of args) {
    const values = fields.getAll('arg.' + name);
    if (values.length > 1) throw new Error('Give ' + name + ' once.');
    const raw = values[0];
    const choices = choiceList(schema);
    if (choices && raw) {
      const index = Number(raw);
      if (!Number.isInteger(index) || String(index) !== raw || choices[index] === undefined) throw new Error('Choose a listed value for ' + name + '.');
      input.push([name, choices[index]]);
    } else if (!choices && schema.type === 'boolean') input.push([name, raw === 'on']);
    else if (raw !== undefined && (raw !== '' || required && schema.type === 'string')) {
      let value: Json = raw;
      if (schema.type === 'number' || schema.type === 'integer') {
        if (raw.trim() === '' || !Number.isFinite(Number(raw))) throw new Error('Enter a number for ' + name + '.');
        value = Number(raw);
      } else if (complex(schema)) {
        try { value = JSON.parse(raw) as Json; } catch { throw new Error('Enter JSON for ' + name + '.'); }
      }
      input.push([name, value]);
    }
  }
  return Object.fromEntries(input);
}

function control(name: string, schema: Schema, required: boolean, value: Json | undefined, fields?: URLSearchParams, multiline = false): string {
  const common = attr('name', 'arg.' + name);
  const raw = fields?.get('arg.' + name);
  const choices = choiceList(schema);
  if (choices) {
    const selected = fields ? raw : String(choices.findIndex(choice => value !== undefined && same(choice, value)));
    const options = choices.map((choice, i) => '<option value="' + i + '"' + (selected === String(i) ? ' selected' : '') + '>' + escapeHTML(valueText(choice)) + '</option>');
    return '<select' + common + (required ? ' required' : '') + '>' + (required ? '' : '<option value=""></option>') + options.join('') + '</select>';
  }
  if (schema.type === 'boolean') return '<input type="checkbox"' + common + ((fields ? raw === 'on' : value === true) ? ' checked' : '') + '>';
  const shown = fields ? raw ?? '' : valueText(value);
  const attrs = common + (required ? ' required' : '');
  if (multiline) return '<textarea rows="1" data-composer="multiline"' + common + (typeof schema.minLength === 'number' && schema.minLength > 0 && required ? ' required' : '') + '>' + escapeHTML(shown) + '</textarea>';
  if (complex(schema)) return '<textarea' + attrs + '>' + escapeHTML(shown) + '</textarea>';
  const numeric = schema.type === 'number' || schema.type === 'integer';
  return '<input' + attrs + attr('type', numeric ? 'number' : 'text') + attr('value', shown) +
    (numeric ? attr('step', schema.type === 'integer' ? '1' : 'any') +
      attr('min', typeof schema.minimum === 'number' ? String(schema.minimum) : undefined) +
      attr('max', typeof schema.maximum === 'number' ? String(schema.maximum) : undefined) : '') + '>';
}

const note = (kind: string, text?: string) => text === undefined ? '' : '<small data-kind="' + kind + '">' + escapeHTML(text) + '</small>';

/** What an HTML renderer is given beside its node. */
export type HTMLAt = {
  readonly path: Path;
  readonly key: string;
  /** The scene's whole tree. */
  readonly scene: JsonGroup;
  /** A link's `href`, where the address is served. */
  readonly href: (address: string) => string | undefined;
  /** Draws a child as the presenter does. */
  readonly draw: (child: Json, path: Path, key?: string) => string;
  /** An action's form, with its version, path, fields and what its last submission was told. */
  readonly form: (action: JsonGroup, path: Path, liveValue?: Json) => string;
  /** A list, its rows drawn as the presenter does; in a sidebar, a row's one action stands for the row. */
  readonly list: (items: readonly Json[], path: Path, inSidebar?: boolean, current?: Json) => string;
  /** The node's own title, description and format, where it has them (spec 3.7). Its parent labels it by its title. */
  readonly words: Words;
};
/** Draws a node as HTML text. */
export type HTMLRenderer = (node: Json, at: HTMLAt) => string;
/** An HTML presenter: a renderer for each kind and named part it draws (see `htmlPresenter`). */
export type HTMLPresenter = { readonly [kindOrPart: string]: HTMLRenderer };

export function htmlPage(address: string, scene: Whole, href: (address: string) => string | undefined, sent: Submission | undefined,
  recall: ((path: Path, schema: Json | undefined) => JsonGroup | undefined) | undefined, presenter: HTMLPresenter): HTMLPage {
  function form(action: JsonGroup, path: Path, liveValue?: Json): string {
    const parent = path.at(-1) === '$say' ? at(scene.tree, path.slice(0, -1)) : undefined;
    const composer = isObject(parent) && parent.$ === 'conversation';
    const label = escapeHTML(stringOf(action.title) ?? (composer ? 'Send' : String(path.at(-1) ?? '')));
    const named = JSON.stringify(path);
    const feedback = sent && JSON.stringify(sent.path) === named ? sent : undefined;
    const args = argumentsOf(action.input);
    const saved = recall?.(path, action.input);
    function initial(name: string, schema: Schema): Json | undefined {
      if (name === 'value' && liveValue !== undefined) return liveValue;
      if (!saved || schema.writeOnly === true || schema.format === 'password') return schema.default;
      return Object.hasOwn(saved, name) ? saved[name] : undefined;
    }
    const controls = args.map(({ name, schema, required }) => '<label><span>' + escapeHTML(stringOf(schema.title) ?? name) + '</span>' +
      control(name, schema, required, initial(name, schema), feedback?.fields, composer && parent.multiline === true && name === 'text') +
      note('issue', stringOf(feedback?.refusal.issues && Object.hasOwn(feedback.refusal.issues, name) ? feedback.refusal.issues[name] : undefined)) + '</label>').join('');
    return '<form method="post"' + attr('action', href(address)) + ' data-kind="action"' + attr('title', stringOf(action.description)) + '>' +
      '<input type="hidden" name="action"' + attr('value', named) + '><input type="hidden" name="at"' + attr('value', scene.version) + '>' +
      '<fieldset' + (typeof action.off === 'string' ? ' disabled' : '') + '>' + (args.length ? '<legend>' + label + '</legend>' : '') + controls +
      '<button type="submit"' + attr('data-effect', stringOf(action.effect)) + '>' + label + '</button></fieldset>' + note('off', stringOf(action.off)) + '</form>';
  }
  function list(items: readonly Json[], path: Path, inSidebar = false, current?: Json): string {
    const childPath = (row: Json, i: number): Path => [...path, isObject(row) && typeof row.id === 'string' ? row.id : i];
    const isAct = (member: Json | undefined): boolean => markOf(member) === 'action';
    // Plain rows, each a group of values and actions, are a table: a column for each value's key, and the row's
    // actions in its last cell, each column headed by its values' own title where they have one (spec 3.7).
    const plain = (row: Json): row is JsonGroup => markOf(row) === 'group'
      && Object.values(membersOf(row)).every(member => markOf(member) === 'value' || isAct(member));
    const heading = (rows: readonly JsonGroup[], k: string): string => {
      const said = rows.map(row => wordsOf(get(membersOf(row), k))).find(words => words.title !== undefined);
      return '<th' + attr('title', said?.description) + '>' + escapeHTML(said?.title ?? k) + '</th>';
    };
    if (!inSidebar && items.length && items.every(plain)) {
      const columns = new Set<string>();
      let hasActions = false;
      for (const row of items) for (const [k, member] of Object.entries(membersOf(row))) {
        if (isAct(member)) hasActions = true;
        else columns.add(k);
      }
      const rows = items.map((row, i) => {
        const rowPath = childPath(row, i);
        const members = membersOf(row);
        const actions = keysOf(members).filter(k => isAct(get(members, k)));
        return '<tr>' + [...columns].map(k => '<td>' + draw(get(members, k) ?? null, [...rowPath, k]) + '</td>').join('') +
          (hasActions ? '<td data-kind="row-actions">' + actions.map(k => draw(get(members, k)!, [...rowPath, k])).join('') + '</td>' : '') + '</tr>';
      });
      return '<table data-kind="rows"><thead><tr>' + [...columns].map(k => heading(items, k)).join('') +
        (hasActions ? '<th></th>' : '') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
    }
    return '<ul data-kind="list">' + items.map((item, i) => {
      const at = childPath(item, i);
      const action = inSidebar ? sidebarControl(item) : undefined;
      return '<li' + (currentSidebarRow(current, item) ? ' aria-current="true"' : '') + '>' + (action ? draw(action.node, [...at, action.key]) : draw(item, at)) + '</li>';
    }).join('') + '</ul>';
  }
  function draw(node: Json, path: Path, key = String(path.at(-1) ?? '').replace(/^\$/, '')): string {
    const part = partName(node);
    const kind = part ?? (markOf(node) === 'action' || markOf(node) === 'group' || markOf(node) === 'list' ? markOf(node) as string : 'value');
    const renderer = presenter[kind] ?? presenter.group as HTMLRenderer;
    return renderer(node, {
      path, key, href, scene: scene.tree,
      draw: (child, at, childKey) => draw(child, at, childKey),
      form: (action, at, liveValue) => form(action, at, liveValue),
      list: (items, at, inSidebar, current) => list(items, at, inSidebar, current),
      words: wordsOf(node),
    });
  }
  return { address, tree: scene.tree, escape: escapeHTML, render(path = []) {
    const node = at(scene.tree, path);
    return node === undefined ? '' : draw(node, path);
  } };
}

/**
 * The HTML presenter: a renderer for each kind (`value`, `group`, `list`, `action`, `link`) and named part (`conversation`,
 * `approval`, `field`, `image`, `sidebar`), each writing HTML text that works without JavaScript. Give it to `html()`, or
 * spread it and put your own renderer in place of one: `{...htmlPresenter, approval: myApproval}`.
 */
export const htmlPresenter: HTMLPresenter = {
  value: node => {
    const held = valueOf(node);
    return '<span data-kind="value">' + escapeHTML(held === null ? '—' : String(held)) + '</span>';
  },

  list: (node, at) => at.list(itemsOf(node), at.path),

  action: (node, at) => at.form(node as JsonGroup, at.path),

  link: (node, at) => {
    const link = node as JsonGroup;
    return '<a data-kind="link"' + attr('href', at.href(stringOf(link.to) ?? '/')) + attr('title', stringOf(link.description)) + '>' +
      escapeHTML(stringOf(link.title) ?? linkLabel(at.key)) + '</a>';
  },

  field: (node, at) => {
    const field = node as JsonGroup;
    return '<section data-kind="field"' + attr('title', stringOf(field.description)) + '><span>' + escapeHTML(stringOf(field.title) ?? at.key) + '</span>' +
      (isObject(field.set) && markOf(field.set) === 'action' ? at.form(field.set, [...at.path, '$set'], field.value) : '<span data-kind="value">' + escapeHTML(String(field.value ?? '—')) + '</span>') + '</section>';
  },

  image: node => {
    const image = node as JsonGroup;
    return '<figure data-kind="image"><img' + attr('src', stringOf(image.src)) + attr('alt', stringOf(image.description) ?? '') +
      '><figcaption>' + (typeof image.title === 'string' ? '<strong>' + escapeHTML(image.title) + '</strong> ' : '') + escapeHTML(stringOf(image.description) ?? '') + '</figcaption></figure>';
  },

  // JSON handed on as it is (spec 7.7), which only the app's own renderer draws: this one says what it is.
  data: node => '<p data-kind="data">' + escapeHTML(stringOf((node as JsonGroup).description) ?? '') + '</p>',

  approval: (node, at) => {
    const approval = node as JsonGroup;
    // Its answers are the app's own members, each a node.
    return '<article data-kind="approval"' + attr('title', stringOf(approval.description)) + '>' + (typeof approval.title === 'string' ? '<h4>' + escapeHTML(approval.title) + '</h4>' : '') +
      (typeof approval.summary === 'string' ? '<p>' + escapeHTML(approval.summary) + '</p>' : '') +
      keysOf(approval).filter(k => !['id', 'title', 'description', 'summary'].includes(k)).map(k => at.draw(get(approval, k)!, [...at.path, k])).join('') + '</article>';
  },

  sidebar: (node, at) => {
    const sidebar = node as JsonGroup;
    // What a sidebar holds is a node; its own title heads the region (spec 3.7, 7.6).
    const value = get(sidebar, 'value') ?? null;
    const words = wordsOf(value);
    const path = [...at.path, '$value'];
    const extras = keysOf(sidebar).filter(k => !['value', 'beside', 'after', 'narrow', 'current'].includes(k));
    return '<section data-kind="sidebar"' + (sidebar.beside === true ? ' data-beside' : '') + '>' +
      (words.title === undefined ? '' : '<h3' + attr('title', words.description) + '>' + escapeHTML(words.title) + '</h3>') +
      (markOf(value) === 'list' ? at.list(itemsOf(value), path, true, sidebar.current) : at.draw(value, path, at.key)) +
      extras.map(k => at.draw(get(sidebar, k)!, [...at.path, k])).join('') + '</section>';
  },

  conversation: (node, at) => {
    const conversation = node as JsonGroup;
    const messages = isList(conversation.messages) ? conversation.messages.filter(isObject) : [];
    return '<section data-kind="conversation"><h3>' + escapeHTML(stringOf(conversation.title) ?? linkLabel(at.key)) + '</h3>' + (messages.length ? '' : '<p data-kind="empty">Nothing has been said yet.</p>') +
      '<ol data-kind="messages">' + messages.map(message => '<li data-kind="message"' + attr('data-status', stringOf(message.status)) + (message.own ? ' data-own' : '') +
        '><span data-kind="speaker">' + escapeHTML(stringOf(message.speaker) ?? '') + '</span>' + note('only', stringOf(message.only)) +
        '<span data-kind="text">' + escapeHTML(stringOf(message.text) ?? '') + '</span>' + note('reason', stringOf(message.reason)) + '</li>').join('') +
      '</ol>' + note('error', stringOf(conversation.error)) + (conversation.open === false ? note('ended', 'The conversation has ended.') : '') +
      // Its approvals by their `id`, its own `say` named with `$`, then the app's own members (spec 3.8).
      (isList(conversation.approvals) ? conversation.approvals.map((approval, i) => at.draw(approval, [...at.path, '$approvals', isObject(approval) && typeof approval.id === 'string' ? approval.id : i])).join('') : '') +
      (conversation.say === undefined ? '' : at.draw(conversation.say, [...at.path, '$say'], 'say')) +
      keysOf(conversation).filter(k => !['id', 'title', 'description', 'messages', 'open', 'error', 'multiline', 'say', 'approvals'].includes(k)).map(k => at.draw(get(conversation, k)!, [...at.path, k])).join('') + '</section>';
  },

  group: (node, at) => {
    const group = node as JsonGroup;
    // A part this presenter does not know is drawn as a group of its members (spec 3.6).
    const members = markOf(group) === 'group' ? membersOf(group) : group;
    const sidebars: { key: string; node: JsonGroup }[] = [];
    const conversation = mainConversation(group);
    let content = '<dl data-kind="group">' + keysOf(members).map(k => {
      const child = get(members, k)!;
      if (markOf(child) === 'sidebar') {
        sidebars.push({ key: k, node: child as JsonGroup });
        return '';
      }
      if (conversation?.key === k) {
        const item = conversation.item;
        return item ? '<div data-member="conversation"><dd>' + at.draw(item.node, [...at.path, k, item.id]) + '</dd></div>' : '';
      }
      // A member is labelled by its own title, or its key; a link's title is what it shows, so its key labels it.
      const kind = partName(child) ?? kindOf(child);
      const label = kind !== 'action' && kind !== 'field' && kind !== 'conversation' && (kind !== 'link' || (isObject(child) && typeof child.title === 'string'));
      const said: Words = kind === 'link' ? {} : wordsOf(child);
      return '<div' + attr('data-member', kind) + '>' + (label ? '<dt' + attr('title', said.description) + '>' + escapeHTML(said.title ?? k) + '</dt>' : '') + '<dd>' + at.draw(child, [...at.path, k]) + '</dd></div>';
    }).join('') + '</dl>';
    for (const { key, node: sidebar } of sidebars.reverse()) {
      const region = '<div data-kind="sidebar-region">' + at.draw(sidebar, [...at.path, key]) + '</div>';
      content = '<div data-kind="sidebar-layout"' + (sidebar.beside === true ? ' data-beside' : '') +
        (sidebar.narrow === true ? ' data-narrow' : '') + '>' +
        (sidebar.after === true ? content + region : region + content) + '</div>';
    }
    return content;
  },
};
