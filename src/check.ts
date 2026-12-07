/**
 * A check that a tree of the written form fits the data model (spec section 3) and its one form (spec section 4). Each
 * failure is a sentence that names the path.
 *
 * It checks the members of section 7 only where they hold nodes, and it cannot check what only two trees show, such as
 * a row's `id` that changed.
 */
import { FIELDS, MARK, NODE_MEMBERS, PART_MEMBERS, fieldsOf, memberOf, wellFormed } from './apply.ts';
import { entriesOf, fieldProblem, isList, isObject, where } from './json.ts';
import type { Json, JsonGroup, Step } from './types.ts';

/** One letter, then letters, digits, `_` and `-`, of any script (spec 3.3). */
const NAME = /^\p{L}[\p{L}\p{N}_-]*$/u;
/** Whether a key is a name, as a key that leads to an action or a named part must be. */
export const isName = (key: string): boolean => NAME.test(key);

/** The names this version defines for a part (spec section 7). */
export const PARTS: readonly string[] = Object.keys(PART_MEMBERS);

const ACTION = 1;
const PART = 2;

/** Every way in which a tree does not fit, each as a sentence. An empty list says that it fits. */
export function check(tree: Json): string[] {
  const failures: string[] = [];
  const trail: Step[] = [];
  const say = (sentence: string): void => { failures.push(`${where(trail)}${sentence}`); };
  const within = <T>(step: Step, run: () => T): T => {
    trail.push(step);
    const done = run();
    trail.pop();
    return done;
  };

  /** Data, carried as it is: plain JSON all through. */
  const carried = (value: unknown): void => {
    if (value === null || typeof value === 'boolean') return;
    if (typeof value === 'number') { if (!Number.isFinite(value)) say('A number must be finite.'); return; }
    if (typeof value === 'string') { if (!wellFormed(value)) say('A string must not hold half of a surrogate pair.'); return; }
    if (isList(value)) { for (const item of value) carried(item); return; }
    if (isObject(value)) { for (const [, member] of entriesOf(value)) carried(member); return; }
    say(`This holds ${typeof value === 'undefined' ? 'undefined' : `a ${typeof value}`}, which JSON does not have.`);
  };

  /** A field that is the node's words: a string, where there is one. */
  const text = (node: JsonGroup, name: string): void => {
    const value = memberOf(node, name);
    if (value === undefined) return;
    within(`$${name}`, () => {
      if (typeof value !== 'string') say(`A \`${name}\` is a string.`);
      else if (!wellFormed(value)) say('A string must not hold half of a surrogate pair.');
    });
  };

  const action = (node: JsonGroup): void => {
    for (const [name, value] of entriesOf(node)) {
      if (name === MARK) continue;
      within(`$${name}`, () => {
        const problem = fieldProblem(name, value);
        if (problem !== undefined) say(problem);
        else if (name === 'off' && value === '') say('An action\'s `off` is a sentence, never an empty string.');
        else if (name === 'input' && memberOf(value as JsonGroup, 'type') !== 'object') say('An action\'s `input` is a JSON Schema whose top level is an object schema: its `type` must be "object".');
        if (FIELDS.indexOf(name) < 0 || name === 'input' || name === 'output') carried(value);
        else if (typeof value === 'string' && !wellFormed(value)) say('A string must not hold half of a surrogate pair.');
      });
    }
  };

  /** The `id` of every item where the list holds an action: each a row (spec 3.4). */
  const rows = (items: readonly Json[]): void => {
    const seen = new Map<string, number>();
    items.forEach((item, index) => within(index, () => {
      const id = isObject(item) && memberOf(item, MARK) !== 'action' ? memberOf(item, 'id') : undefined;
      if (!isObject(item) || memberOf(item, MARK) === 'action') say('This list holds an action, so each of its items must be a row: a group or a named part with an `id`.');
      else if (typeof id !== 'string' || id === '') say('This list holds an action, so each of its items must be a row, and a row\'s `id` is a string that is not empty.');
      else if (seen.has(id)) say(`This row has the \`id\` ${JSON.stringify(id)}, which the item at ${seen.get(id)} of the list has too.`);
      else seen.set(id, index);
    }));
  };

  /** Each of a list's items, a node; and its rows, where it holds an action. */
  const items = (list: readonly Json[], step: (index: number) => Step): number => {
    let holds = 0;
    list.forEach((item, index) => { holds |= within(step(index), () => visit(item)); });
    if (holds & ACTION) rows(list);
    return holds;
  };

  /** A member under a key: a node, its key a name where it leads to an action or a named part. */
  const member = (key: string, node: Json): number => {
    if (key.charCodeAt(0) === 36) within(key, () => say('No key starts with `$` (spec 3.3).'));
    if (!wellFormed(key)) within(key, () => say('A key must not hold half of a surrogate pair.'));
    const below = within(key, () => visit(node));
    if (below !== 0 && !isName(key)) within(key, () => say(`This key leads to ${below & ACTION ? 'an action' : 'a named part'}, so it must be a name: one letter, then letters, digits, _ and -.`));
    return below;
  };

  /** Checks one node, and answers whether it holds an action or a named part at any depth, itself included. */
  const visit = (node: Json): number => {
    if (!isObject(node)) {
      say(`This is ${node === null ? 'null' : isList(node) ? 'an array' : typeof node === 'undefined' ? 'undefined' : `a ${typeof node}`}, and every node is an object whose \`$\` says what it is.`);
      return 0;
    }
    const mark = memberOf(node, MARK);
    if (typeof mark !== 'string') { say('The member `$` says what a node is, and must be a string.'); return 0; }
    switch (mark) {
      case 'action':
        action(node);
        return ACTION;
      case 'value': {
        for (const word of ['title', 'description', 'format']) text(node, word);
        if (!Object.prototype.hasOwnProperty.call(node, 'value')) { say('A value has its `value`, null where it holds nothing.'); return 0; }
        const held = memberOf(node, 'value');
        within('$value', () => {
          if (held !== null && typeof held === 'object') say('A value holds null, a boolean, a number or a string.');
          else carried(held);
        });
        return 0;
      }
      case 'list': {
        for (const word of ['title', 'description']) text(node, word);
        const list = memberOf(node, 'items');
        if (!isList(list)) { say('A list has its `items`, an array.'); return 0; }
        return items(list, index => index);
      }
      case 'group': {
        for (const word of ['title', 'description']) text(node, word);
        const id = memberOf(node, 'id');
        if (id !== undefined) within('$id', () => {
          if (typeof id !== 'string' || id === '') say('A group\'s `id` is a string that is not empty.');
          else if (id.charCodeAt(0) === 36) say('No `id` starts with `$` (spec 3.4).');
        });
        const members = memberOf(node, 'members');
        if (!isObject(members)) { say('A group has its `members`, an object.'); return 0; }
        let holds = 0;
        for (const [key, each] of entriesOf(members)) holds |= member(key, each);
        return holds;
      }
      default: {
        const own = fieldsOf(mark);
        if (own === undefined && mark.indexOf('.') < 0) say(`A named part is one of ${Object.keys(PART_MEMBERS).join(', ')}, or has a name that contains a dot. This one is named ${JSON.stringify(mark)}.`);
        const holding = (own === undefined ? undefined : NODE_MEMBERS[mark]) ?? {};
        let holds = PART;
        for (const [name, value] of entriesOf(node)) {
          if (name === MARK) continue;
          if (own !== undefined && own.includes(name)) {
            if (holding[name] === 'node') holds |= within(`$${name}`, () => visit(value));
            else if (holding[name] === 'nodes') holds |= within(`$${name}`, () => isList(value) ? items(value, index => index) : (say('This member holds a list of nodes.'), 0));
            else within(`$${name}`, () => carried(value));
          } else if (own === undefined && !isObject(value)) within(name, () => carried(value));
          else holds |= member(name, value);
        }
        return holds;
      }
    }
  };

  if (!isObject(tree) || memberOf(tree, MARK) !== 'group') failures.push('At the top: The top of a tree must be a group.');
  else visit(tree);
  return failures;
}
