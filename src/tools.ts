/**
 * A scene's actions as tools, for a door whose host takes a list of tools: WebMCP now, and the Model Context
 * Protocol's tools made from a pinned scene later (bindings/webmcp.md section 2).
 *
 * An action is a tool. An action in a row is one tool for its list, the row's `id` an argument, `_id` for the first
 * list on the way down and `_id2`, `_id3` for lists inside it. Where the rows that hold an action differ in its
 * `input` or its `effect`, no tool is made for it, and it is taken by its path. A tool's name is the action's path
 * without its rows, made to fit the host's rule for names; the path stays the action's true name.
 */
import { MARK, markOf, memberOf } from './apply.ts';
import { get, isList, isObject } from './json.ts';
import { children } from './path.ts';
import type { Json, JsonGroup, Path } from './types.ts';

export type ToolOf = {
  /** The tool's name, by the host's rule. */
  readonly name: string;
  readonly title: string;
  readonly description: string;
  /** The action's `input` with an argument for each row on the way, or an object schema of those alone. */
  readonly inputSchema: JsonGroup;
  /** The action's `effect`, where it has one. */
  readonly effect?: 'read' | 'destroy';
  /** The steps down to the action, `null` where a row's `id` is given as an argument. */
  readonly steps: ReadonlyArray<string | null>;
};

export type ToolRule = {
  /** The longest a name may be. */
  readonly longest: number;
  /** Whether a `.` may be in a name. Where it may not, the keys are joined by `_`. */
  readonly dot: boolean;
};

/** The rows' arguments, in order: `_id`, `_id2`, `_id3`. */
const rowArgument = (index: number): string => index === 0 ? '_id' : `_id${index + 1}`;

const isAction = (node: Json | undefined): node is JsonGroup => isObject(node) && memberOf(node, MARK) === 'action';

/** A short mark made from a text, the same each time: six letters and digits. */
export function mark(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(36).padStart(6, '0').slice(-6);
}

/** A tool's name from an action's keys: each kept where it fits the rule, and marked where anything was lost. */
export function nameOf(keys: readonly string[], rule: ToolRule): string {
  const joined = keys.join(rule.dot ? '.' : '_');
  const plain = keys.map(key => key.replace(/[^A-Za-z0-9_-]/g, '_')).join(rule.dot ? '.' : '_');
  const lost = plain !== joined || plain.length > rule.longest;
  return lost ? `${plain.slice(0, rule.longest - 7)}_${mark(keys.join('\u0000'))}` : plain;
}

/** Every tool a tree's actions make, in the tree's order, and the actions that make none, by their path with rows left out. */
export function toolsOf(tree: JsonGroup, rule: ToolRule, reserved: readonly string[] = []): { readonly tools: ToolOf[]; readonly untooled: string[][] } {
  const found = new Map<string, { keys: string[]; steps: Array<string | null>; action: JsonGroup; alike: boolean; sign: string }>();
  const visit = (node: Json | undefined, keys: string[], steps: Array<string | null>): void => {
    if (isAction(node)) {
      const at = keys.join('\u0000');
      const sign = JSON.stringify([get(node, 'input') ?? null, get(node, 'effect') ?? null]);
      const was = found.get(at);
      if (was === undefined) found.set(at, { keys, steps, action: node, alike: true, sign });
      else if (was.sign !== sign) was.alike = false;
      return;
    }
    // A list's rows are one tool, the row's `id` an argument; a list that is no list of rows names no action.
    const listed = isList(node) || markOf(node) === 'list';
    for (const [step, child] of children(node)) {
      if (typeof step !== 'string') continue;
      if (listed) visit(child, keys, [...steps, null]);
      else visit(child, [...keys, step.replace(/^\$/, '')], [...steps, step]);
    }
  };
  visit(tree, [], []);

  const tools: ToolOf[] = [];
  const untooled: string[][] = [];
  const named = new Set(reserved);
  for (const each of found.values()) {
    if (!each.alike) {
      untooled.push(each.keys);
      continue;
    }
    const input = get(each.action, 'input');
    const properties: { [name: string]: Json } = {};
    const required: string[] = [];
    // Each row's argument names the list it is a row of: the key just before it on the way down.
    const lists = each.steps.flatMap((step, index) => step === null ? [String(each.steps[index - 1] ?? 'the list')] : []);
    lists.forEach((list, index) => {
      properties[rowArgument(index)] = { type: 'string', description: `The id of a row of ${list}.` };
      required.push(rowArgument(index));
    });
    let inputSchema: JsonGroup;
    if (isObject(input)) {
      const own = isObject(memberOf(input, 'properties')) ? memberOf(input, 'properties') as JsonGroup : {};
      if (required.some(key => Object.prototype.hasOwnProperty.call(own, key))) {
        untooled.push(each.keys);
        continue;
      }
      const needs = isList(memberOf(input, 'required')) ? memberOf(input, 'required') as Json[] : [];
      inputSchema = { ...input, type: 'object', properties: { ...properties, ...own }, ...(required.length + needs.length === 0 ? {} : { required: [...required, ...needs] }) };
    } else inputSchema = { type: 'object', properties, ...(required.length === 0 ? {} : { required }), additionalProperties: false };
    const title = get(each.action, 'title');
    const description = get(each.action, 'description');
    const effect = get(each.action, 'effect');
    let name = nameOf(each.keys, rule);
    // Two actions whose names came out alike are told apart by a mark made from the whole path.
    for (let suffix = 0; named.has(name); suffix++) {
      name = `${nameOf(each.keys, rule).slice(0, rule.longest - 7)}_${mark(JSON.stringify([each.keys, suffix]))}`;
    }
    named.add(name);
    tools.push({
      name,
      title: typeof title === 'string' ? title : each.keys.join(' '),
      description: typeof description === 'string' && description !== '' ? description : `The action ${each.keys.join('.')}.`,
      inputSchema,
      ...(effect === 'read' || effect === 'destroy' ? { effect } : {}),
      steps: each.steps,
    });
  }
  return { tools, untooled };
}

/** A call of a tool as an act: the action's path with the rows' ids put in, and its own arguments. Undefined where a row's id is missing. */
export function callOf(tool: ToolOf, args: JsonGroup): { readonly path: Path; readonly input: JsonGroup } | undefined {
  const path: string[] = [];
  let row = 0;
  for (const step of tool.steps) {
    if (step !== null) {
      path.push(step);
      continue;
    }
    const id = args[rowArgument(row++)];
    if (typeof id !== 'string' || id === '') return undefined;
    path.push(id);
  }
  const rowKeys = new Set(Array.from({ length: row }, (_, index) => rowArgument(index)));
  return { path, input: Object.fromEntries(Object.entries(args).filter(([name]) => !rowKeys.has(name))) };
}
