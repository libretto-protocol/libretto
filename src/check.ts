/**
 * A check that a tree of the written form fits the data model (spec section 3), and the marks of section 4 that a
 * tree held in memory still shows. Each failure is a sentence that names the path.
 *
 * It does not check what the named parts of section 7 hold, and it cannot check what only two trees show, such as a
 * row's `id` that changed.
 */
import { FIELDS, MARK, memberOf, wellFormed } from './apply.ts';
import { entriesOf, fieldProblem, isList, isObject, keyOf, where } from './json.ts';
import type { Json, Step } from './types.ts';

/** One letter, then letters, digits, `_` and `-`, of any script (spec 3.2). */
const NAME = /^\p{L}[\p{L}\p{N}_-]*$/u;
/** Whether a key is a name, as a key that leads to an action or a named part must be. */
export const isName = (key: string): boolean => NAME.test(key);

/** The names this version defines for a part (spec section 7). */
export const PARTS: readonly string[] = ['talk', 'card', 'field', 'image', 'link', 'sidebar', 'value', 'group', 'list'];

/** The parts that give a value, a group or a list words of its own (spec 7.7), which no list holds as an item. */
const WORDED: readonly string[] = ['value', 'group', 'list'];

const ACTION = 1;
const PART = 2;

/** Every way in which a tree does not fit, each as a sentence. An empty list says that it fits. */
export function check(tree: Json): string[] {
  const failures: string[] = [];
  const trail: Step[] = [];
  const say = (sentence: string): void => { failures.push(`${where(trail)}${sentence}`); };

  /** A value carried as it is (an action's field): plain JSON all through. */
  const carried = (value: unknown): void => {
    if (value === null || typeof value === 'boolean') return;
    if (typeof value === 'number') { if (!Number.isFinite(value)) say('A number must be finite.'); return; }
    if (typeof value === 'string') { if (!wellFormed(value)) say('A string must not hold half of a surrogate pair.'); return; }
    if (isList(value)) { for (const item of value) carried(item); return; }
    if (isObject(value)) { for (const [, member] of entriesOf(value)) carried(member); return; }
    say(`This holds ${typeof value === 'undefined' ? 'undefined' : `a ${typeof value}`}, which JSON does not have.`);
  };

  const action = (node: Json): void => {
    const seen = new Set<string>();
    for (const [name, value] of entriesOf(node as never)) {
      if (name === MARK) continue;
      const field = keyOf(name);
      trail.push(field);
      if (seen.has(field)) say('This field occurs twice.');
      seen.add(field);
      const problem = fieldProblem(field, value);
      if (problem !== undefined) say(problem);
      else if (field === 'off' && value === '') say('An action\'s `off` is a sentence, never an empty string.');
      else if (field === 'input' && memberOf(value as never, 'type') !== 'object') say('An action\'s `input` is a JSON Schema whose top level is an object schema: its `type` must be "object".');
      if (FIELDS.indexOf(field) < 0 || field === 'input' || field === 'output') carried(value);
      else if (typeof value === 'string' && !wellFormed(value)) say('A string must not hold half of a surrogate pair.');
      trail.pop();
    }
  };

  const rows = (list: readonly Json[]): void => {
    const seen = new Map<string, number>();
    list.forEach((item, index) => {
      trail.push(index);
      const id = isObject(item) && memberOf(item, MARK) !== 'action' ? memberOf(item, 'id') : undefined;
      if (!isObject(item) || memberOf(item, MARK) === 'action') say('This list holds an action, so each of its items must be a row: a group or a named part with an `id`.');
      else if (typeof id !== 'string' || id === '') say('This list holds an action, so each of its items must be a row, and a row\'s `id` is a string that is not empty.');
      else if (seen.has(id)) say(`This row has the \`id\` ${JSON.stringify(id)}, which the item at ${seen.get(id)} of the list has too.`);
      else seen.set(id, index);
      trail.pop();
    });
  };

  /** Checks one node, and answers whether it holds an action or a named part at any depth, itself included. */
  const visit = (node: Json): number => {
    if (node === null || typeof node === 'boolean') return 0;
    if (typeof node === 'number') { if (!Number.isFinite(node)) say('A number must be finite.'); return 0; }
    if (typeof node === 'string') { if (!wellFormed(node)) say('A string must not hold half of a surrogate pair.'); return 0; }
    if (isList(node)) {
      let holds = 0;
      for (let index = 0; index < node.length; index++) {
        trail.push(index);
        const item = node[index] as Json;
        const mark = isObject(item) ? memberOf(item, MARK) : undefined;
        if (typeof mark === 'string' && WORDED.includes(mark)) say(`A list's item is never a \`${mark}\` part: an item has no key whose words it would take. Give words to the list, or to what a row holds.`);
        holds |= visit(item);
        trail.pop();
      }
      if (holds & ACTION) rows(node);
      return holds;
    }
    if (!isObject(node)) {
      say(`This is ${typeof node === 'undefined' ? 'undefined' : `a ${typeof node}`}, which is not a node.`);
      return 0;
    }
    let holds = 0;
    const mark = memberOf(node, MARK);
    if (mark !== undefined) {
      if (typeof mark !== 'string') { say('The member `$` says what an object is, and must be a string.'); return 0; }
      if (mark === 'action') { action(node); return ACTION; }
      holds = PART;
      if (PARTS.indexOf(mark) < 0 && mark.indexOf('.') < 0) say(`A named part is one of ${PARTS.join(', ')}, or has a name that contains a dot. This one is named ${JSON.stringify(mark)}.`);
    }
    const seen = new Set<string>();
    for (const [name, member] of entriesOf(node)) {
      if (name === MARK) continue;
      const key = keyOf(name);
      trail.push(key);
      if (seen.has(key)) say('This key occurs twice in its group.');
      seen.add(key);
      if (!wellFormed(key)) say('A key must not hold half of a surrogate pair.');
      const below = visit(member);
      if (below !== 0 && !isName(key)) say(`This key leads to ${below & ACTION ? 'an action' : 'a named part'}, so it must be a name: one letter, then letters, digits, _ and -.`);
      trail.pop();
      holds |= below;
    }
    return holds;
  };

  if (!isObject(tree) || memberOf(tree, MARK) !== undefined) failures.push('At the top: The top of a tree must be a group.');
  visit(tree);
  return failures;
}
