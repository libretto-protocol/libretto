/**
 * A conformance suite (spec section 9): it drives any server through its three functions as one seat, and says in
 * sentences where the server departs from the spec. An empty list says that nothing was found, not that the server
 * conforms: the suite sees only the scenes it reaches and the moments it asks at.
 *
 * It reads each scene whole, from the version it was given and from a version no server gave, and checks the tree
 * against the data model. It checks every action, and it acts only where the spec has the server refuse: on an action
 * that is off, and at a path that names nothing. It follows links and `moved`. It takes an action only where the
 * caller lists it as one that may be taken.
 *
 * A scene that changes on its own while the suite runs can look like a departure. The suite compares two answers only
 * where they name the same version, and says so where it could not compare.
 */
import { apply } from './apply.ts';
import { check } from './check.ts';
import { isList, isObject, memberOf, same } from './json.ts';
import { actions } from './path.ts';
import type { Json, JsonGroup, Path, Seated } from './types.ts';

export type ConformOptions = {
  /** The addresses to start from. */
  readonly start: readonly string[];
  /** The most scenes to read, following links and `moved`. 20 where it is not given. */
  readonly scenes?: number;
  /** Actions that may be taken, each with arguments that fit. Without it no action is taken. */
  readonly acts?: ReadonlyArray<{ readonly address: string; readonly path: Path; readonly input?: Json }>;
};

/** A version that no server gives. */
const UNKNOWN = 'a version no server gave';
type Answer = { readonly [member: string]: unknown };

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Where a server departs from the spec, each as a sentence. */
export async function conform(seated: Seated, options: ConformOptions): Promise<string[]> {
  const found: string[] = [];
  const queue = [...options.start];
  const seen = new Set<string>();
  const most = options.scenes ?? 20;

  /** What kind of answer a read got, with a sentence for each member that is not as section 6.1 has it. */
  const kindOfRead = (answer: Answer, at: string): 'tree' | 'changes' | 'moved' | 'refused' | undefined => {
    if (answer === null || typeof answer !== 'object') {
      found.push(`${at}: the answer to a read is not an object.`);
      return undefined;
    }
    if (answer.moved !== undefined) {
      if (!text(answer.moved) || answer.moved[0] !== '/') found.push(`${at}: \`moved\` is not an address that starts with /.`);
      return 'moved';
    }
    if (answer.tree !== undefined || answer.changes !== undefined) {
      if (!text(answer.version)) found.push(`${at}: an answer that gives a tree or a difference says no version (5.1).`);
      if (answer.busy !== undefined && typeof answer.busy !== 'boolean') found.push(`${at}: \`busy\` is not true or false.`);
      return answer.tree !== undefined ? 'tree' : 'changes';
    }
    if (text(answer.sentence)) {
      if (answer.taken !== undefined) found.push(`${at}: a refused read has \`taken\` (6.3).`);
      return 'refused';
    }
    found.push(`${at}: the answer to a read is none of a tree, a difference, another address and a refusal (6.1).`);
    return undefined;
  };

  const refusal = (answer: Answer, flag: 'taken' | 'ok', at: string): void => {
    if (answer[flag] !== false) return;
    if (!text(answer.sentence)) found.push(`${at}: a refusal has no sentence (6.3).`);
    if (answer.code !== undefined && typeof answer.code !== 'string') found.push(`${at}: a refusal's \`code\` is not a string.`);
  };

  const scene = async (address: string): Promise<void> => {
    const at = `At ${address}`;
    const first = await seated.read({ address }) as Answer;
    const kind = kindOfRead(first, at);
    if (kind === 'moved' && text(first.moved)) queue.push(first.moved);
    if (kind === 'changes') found.push(`${at}: a read without \`since\` was answered a difference (6.1).`);
    if (kind !== 'tree' || !text(first.version)) return;
    const tree = first.tree as JsonGroup;
    const version = first.version;
    for (const failure of check(tree as Json)) found.push(`${at}: the tree does not fit the data model (section 3). ${failure}`);
    if (!isObject(tree)) return;

    // From the version just given: a difference that fits, or the whole tree.
    const again = await seated.read({ address, since: version }) as Answer;
    const againKind = kindOfRead(again, `${at}, read from the version it gave`);
    if (againKind === 'changes') {
      if (again.since !== version) found.push(`${at}: a difference says it starts from ${JSON.stringify(again.since)}, and the read said ${JSON.stringify(version)} (6.1).`);
      if (!isList(again.changes)) found.push(`${at}: \`changes\` is not a list.`);
      else {
        if (again.changes.length === 0 && again.version !== version) found.push(`${at}: an answer with no changes names another version than the one it starts from (6.1).`);
        const applied = apply(tree, again.changes as never);
        if (!applied.ok) found.push(`${at}: the difference does not fit the tree at the version it starts from (section 9). ${applied.sentence}`);
        else {
          const whole = await seated.read({ address }) as Answer;
          if (whole.version === again.version && isObject(whole.tree) && !same(applied.value, whole.tree as Json)) found.push(`${at}: the difference applied to the tree at ${version} does not give the tree at ${String(again.version)} (section 9).`);
        }
      }
    }

    // From a version the server cannot know: the whole tree.
    const lost = await seated.read({ address, since: UNKNOWN }) as Answer;
    if (kindOfRead(lost, `${at}, read from a version it never gave`) === 'changes') found.push(`${at}: a read from a version the server never gave was answered a difference (6.1).`);

    // Every action is checked. An act is made only where the server must refuse it.
    for (const { path, action } of actions(tree as Json)) {
      const named = `${at}, action ${JSON.stringify(path)}`;
      const off = memberOf(action, 'off');
      const input = memberOf(action, 'input');
      const required = isObject(input) ? memberOf(input, 'required') : undefined;
      const checked = await seated.check({ address, path }) as Answer;
      if (checked === null || typeof checked !== 'object' || typeof checked.ok !== 'boolean') found.push(`${named}: a check was answered without \`ok\` (6.5).`);
      else {
        refusal(checked, 'ok', `${named}, check`);
        if (typeof off === 'string' && (checked.ok !== false || checked.sentence !== off)) found.push(`${named}: the action is off, and a check was not refused with its sentence (6.5).`);
        if (typeof off !== 'string' && isList(required) && required.length > 0 && checked.ok !== false) found.push(`${named}: a check with no arguments was answered ok, though the action's \`input\` requires some (6.5).`);
      }
      if (typeof off === 'string') {
        const acted = await seated.act({ address, path }) as Answer;
        if (acted === null || typeof acted !== 'object' || acted.taken !== false || acted.sentence !== off) found.push(`${named}: the action is off, and an act was not refused with its sentence (6.2).`);
      }
    }
    const nowhere = await seated.act({ address, path: ['no-such-action-here'] }) as Answer;
    if (nowhere === null || typeof nowhere !== 'object' || nowhere.taken !== false) found.push(`${at}: an act at a path that names nothing was not refused (6.2).`);
    else refusal(nowhere, 'taken', `${at}, an act at a path that names nothing`);

    // Checks and refused acts change nothing that a seat can see.
    const after = await seated.read({ address, since: version }) as Answer;
    if (after !== null && typeof after === 'object' && after.busy !== true && first.busy !== true && text(after.version) && after.version !== version) found.push(`${at}: the scene's version changed while only checks and refused acts were made, and no answer said busy (6.5). The scene may have changed on its own.`);

    // On to the scenes its links open.
    const links = (node: Json): void => {
      if (isList(node)) for (const item of node) links(item);
      else if (isObject(node)) {
        if (memberOf(node, '$') === 'link') {
          const to = memberOf(node, 'to');
          if (!text(to) || to[0] !== '/') found.push(`${at}: a link's \`to\` is not an address that starts with / (7.5).`);
          else queue.push(to);
        }
        for (const name of Object.keys(node)) links(node[name] as Json);
      }
    };
    links(tree as Json);
  };

  while (queue.length > 0 && seen.size < most) {
    const address = queue.shift() as string;
    if (seen.has(address)) continue;
    seen.add(address);
    await scene(address);
  }

  for (const { address, path, input } of options.acts ?? []) {
    const named = `At ${address}, act ${JSON.stringify(path)}`;
    const before = await seated.read({ address }) as Answer;
    if (!text(before.version) || !isObject(before.tree)) {
      found.push(`${named}: the scene could not be read whole before the act.`);
      continue;
    }
    const acted = await seated.act({ address, path, at: before.version, ...(input === undefined ? {} : { input }) }) as Answer;
    if (acted === null || typeof acted !== 'object' || typeof acted.taken !== 'boolean') {
      found.push(`${named}: an act was answered without \`taken\` (6.2).`);
      continue;
    }
    refusal(acted, 'taken', named);
    if (acted.taken !== true) continue;
    if (acted.version !== undefined && !text(acted.version)) found.push(`${named}: \`version\` is not a string that is not empty (5.1).`);
    if (acted.moved !== undefined && (!text(acted.moved) || acted.moved[0] !== '/')) found.push(`${named}: \`moved\` is not an address that starts with /.`);
    if (acted.changes === undefined) continue;
    if (acted.since !== before.version) found.push(`${named}: the answer's changes start from ${JSON.stringify(acted.since)}, and the act said ${JSON.stringify(before.version)} (6.2).`);
    const applied = isList(acted.changes) ? apply(before.tree as JsonGroup, acted.changes as never) : undefined;
    if (applied === undefined || !applied.ok) {
      found.push(`${named}: the answer's changes do not fit the tree at the version the act said (6.2). ${applied === undefined ? '`changes` is not a list.' : applied.sentence}`);
      continue;
    }
    const whole = await seated.read({ address }) as Answer;
    if (whole.version === acted.version && isObject(whole.tree) && !same(applied.value, whole.tree as Json)) found.push(`${named}: the answer's changes applied to the tree at ${before.version} do not give the tree at ${String(acted.version)} (6.2).`);
  }
  return found;
}
