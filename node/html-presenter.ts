import { get, isList, isObject, keysOf, kindOf, partName, same } from '../src/json.ts';
import { at } from '../src/path.ts';
import { argumentsOf, currentSidebarRow, mainConversation, sidebarAction, linkLabel, type Schema, type Words } from '../src/presenter.ts';
import type { Json, JsonGroup, Path, Refusal, Whole } from '../src/types.ts';

export type HTMLPage = {
  readonly address: string;
  readonly tree: JsonGroup;
  /** Render the whole scene, or a member with its working links and action forms. */
  render(path?: Path): string;
  /** Escape a value for HTML text or a quoted attribute. */
  escape(value: string): string;
};
export type HTMLPresenter = (page: HTMLPage) => string | Promise<string>;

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

export function htmlPage(address: string, scene: Whole, href: (address: string) => string | undefined, sent?: Submission,
  recall?: (path: Path, schema: Json | undefined) => JsonGroup | undefined, words?: (path: Path) => Words | undefined): HTMLPage {
  const note = (kind: string, text?: string) => text === undefined ? '' : '<small data-kind="' + kind + '">' + escapeHTML(text) + '</small>';
  function form(action: JsonGroup, path: Path, liveValue?: Json): string {
    const parent = path.at(-1) === 'say' ? at(scene.tree, path.slice(0, -1)) : undefined;
    const composer = isObject(parent) && parent.$ === 'talk';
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
      control(name, schema, required, initial(name, schema), feedback?.fields, composer && parent.multiline === true && name === 'line') +
      note('issue', stringOf(feedback?.refusal.issues && Object.hasOwn(feedback.refusal.issues, name) ? feedback.refusal.issues[name] : undefined)) + '</label>').join('');
    return '<form method="post"' + attr('action', href(address)) + ' data-kind="action"' + attr('title', stringOf(action.description)) + '>' +
      '<input type="hidden" name="action"' + attr('value', named) + '><input type="hidden" name="at"' + attr('value', scene.version) + '>' +
      '<fieldset' + (typeof action.off === 'string' ? ' disabled' : '') + '>' + (args.length ? '<legend>' + label + '</legend>' : '') + controls +
      '<button type="submit"' + attr('data-effect', stringOf(action.effect)) + '>' + label + '</button></fieldset>' + note('off', stringOf(action.off)) + '</form>';
  }
  function list(items: readonly Json[], path: Path, inSidebar = false, current?: Json): string {
    const childPath = (row: Json, i: number): Path => [...path, isObject(row) && typeof row.id === 'string' ? row.id : i];
    const plain = (row: Json): row is JsonGroup => isObject(row) && kindOf(row) === 'group' && keysOf(row).every(k => {
      const item = get(row, k);
      return item === null || typeof item !== 'object' || kindOf(item) === 'action';
    });
    if (!inSidebar && items.length && items.every(plain)) {
      const columns = new Set<string>();
      let hasActions = false;
      for (const row of items) for (const k of keysOf(row)) {
        if (kindOf(get(row, k)!) === 'action') hasActions = true;
        else if (k !== 'id') columns.add(k);
      }
      const rows = items.map((row, i) => {
        const rowPath = childPath(row, i);
        const actions = keysOf(row).filter(k => kindOf(get(row, k)!) === 'action');
        return '<tr>' + [...columns].map(k => '<td>' + draw(get(row, k) ?? null, [...rowPath, k]) + '</td>').join('') +
          (hasActions ? '<td data-kind="row-actions">' + actions.map(k => draw(get(row, k)!, [...rowPath, k])).join('') + '</td>' : '') + '</tr>';
      });
      return '<table data-kind="rows"><thead><tr>' + [...columns].map(k => '<th>' + escapeHTML(k) + '</th>').join('') +
        (hasActions ? '<th></th>' : '') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
    }
    return '<ul data-kind="list">' + items.map((item, i) => {
      const at = childPath(item, i);
      const action = inSidebar ? sidebarAction(item) : undefined;
      return '<li' + (currentSidebarRow(current, item) ? ' aria-current="true"' : '') + '>' + (action ? draw(action.node, [...at, action.key]) : draw(item, at)) + '</li>';
    }).join('') + '</ul>';
  }
  function draw(node: Json, path: Path, key = String(path.at(-1) ?? '')): string {
    if (isList(node)) return list(node, path);
    if (!isObject(node)) return '<span data-kind="value">' + escapeHTML(node === null ? '—' : String(node)) + '</span>';
    if (kindOf(node) === 'action') return form(node, path);
    const part = partName(node);
    if (part === 'link') return '<a data-kind="link"' + attr('href', href(stringOf(node.to) ?? '/')) + attr('title', stringOf(node.description)) + '>' +
      escapeHTML(stringOf(node.title) ?? linkLabel(key)) + '</a>';
    if (part === 'field') return '<section data-kind="field"><span>' + escapeHTML(key) + '</span>' +
      (isObject(node.set) && kindOf(node.set) === 'action' ? form(node.set, [...path, 'set'], node.value) : draw(node.value ?? null, [...path, 'value'])) + '</section>';
    if (part === 'image') return '<figure data-kind="image"><img' + attr('src', stringOf(node.src)) + attr('alt', stringOf(node.description) ?? '') +
      '><figcaption>' + escapeHTML(stringOf(node.description) ?? '') + '</figcaption></figure>';
    if (part === 'card') return '<article data-kind="card">' + (typeof node.summary === 'string' ? '<p>' + escapeHTML(node.summary) + '</p>' : '') +
      keysOf(node).filter(k => k !== 'id' && k !== 'summary').map(k => draw(get(node, k)!, [...path, k])).join('') + '</article>';
    if (part === 'sidebar') {
      const value = get(node, 'value') ?? null;
      const at = [...path, 'value'];
      const extras = keysOf(node).filter(k => !['value', 'beside', 'after', 'narrow', 'current'].includes(k));
      return '<section data-kind="sidebar"' + (node.beside === true ? ' data-beside' : '') + '>' +
        (isList(value) ? list(value, at, true, node.current) : draw(value, at, key)) +
        extras.map(k => draw(get(node, k)!, [...path, k])).join('') + '</section>';
    }
    if (part === 'talk') {
      const lines = isList(node.lines) ? node.lines.filter(isObject) : [];
      return '<section data-kind="talk"><h3>' + escapeHTML(stringOf(node.title) ?? linkLabel(key)) + '</h3>' + (lines.length ? '' : '<p data-kind="empty">Nothing has been said yet.</p>') +
        '<ol data-kind="lines">' + lines.map(line => '<li data-kind="line"' + attr('data-status', stringOf(line.status)) + (line.own ? ' data-own' : '') +
          '><span data-kind="speaker">' + escapeHTML(stringOf(line.speaker) ?? '') + '</span>' + note('only', stringOf(line.only)) +
          '<span data-kind="text">' + escapeHTML(stringOf(line.text) ?? '') + '</span>' + note('reason', stringOf(line.reason)) + '</li>').join('') +
        '</ol>' + note('error', stringOf(node.error)) + (node.open === false ? note('ended', 'The talk has ended.') : '') +
        keysOf(node).filter(k => !['id', 'title', 'lines', 'open', 'error', 'multiline'].includes(k)).map(k => draw(get(node, k)!, [...path, k])).join('') + '</section>';
    }
    const sidebars: { key: string; node: JsonGroup }[] = [];
    const conversation = mainConversation(node);
    let content = '<dl data-kind="group">' + keysOf(node).map(k => {
      const child = get(node, k)!;
      if (isObject(child) && child.$ === 'sidebar') {
        sidebars.push({ key: k, node: child });
        return '';
      }
      if (conversation?.key === k) {
        const item = conversation.item;
        return item ? '<div data-member="talk"><dd>' + draw(item.node, [...path, k, item.id]) + '</dd></div>' : '';
      }
      const kind = partName(child) ?? kindOf(child);
      const label = kind !== 'action' && kind !== 'field' && kind !== 'talk' && (kind !== 'link' || (isObject(child) && typeof child.title === 'string'));
      const said = label ? words?.([...path, k]) : undefined;
      return '<div' + attr('data-member', kind) + '>' + (label ? '<dt' + attr('title', said?.description) + '>' + escapeHTML(said?.title ?? k) + '</dt>' : '') + '<dd>' + draw(child, [...path, k]) + '</dd></div>';
    }).join('') + '</dl>';
    for (const { key, node: sidebar } of sidebars.reverse()) {
      const region = '<div data-kind="sidebar-region">' + draw(sidebar, [...path, key]) + '</div>';
      content = '<div data-kind="sidebar-layout"' + (sidebar.beside === true ? ' data-beside' : '') +
        (sidebar.narrow === true ? ' data-narrow' : '') + '>' +
        (sidebar.after === true ? content + region : region + content) + '</div>';
    }
    return content;
  }
  return { address, tree: scene.tree, escape: escapeHTML, render(path = []) {
    const node = at(scene.tree, path);
    return node === undefined ? '' : draw(node, path);
  } };
}
