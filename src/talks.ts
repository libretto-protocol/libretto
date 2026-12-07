import { markOf } from './apply.ts';
import { isList, isObject } from './json.ts';
import { children } from './path.ts';
import { linkLabel } from './presenter.ts';
import type { Json, JsonGroup, Path } from './types.ts';

export type Talk = { key: string; title: string; path: Path; node: JsonGroup };

/** The talks a node holds directly: among a group's members, a list's items, or a part's members. */
export function directTalks(node: Json, path: Path): Talk[] {
  const talks: Talk[] = [];
  for (const [step, child] of children(node)) {
    if (markOf(child) !== 'talk') continue;
    const key = String(step).replace(/^\$/, '');
    const talk = child as JsonGroup;
    talks.push({ key, title: typeof talk.title === 'string' ? talk.title : linkLabel(key), path: [...path, step], node: talk });
  }
  return talks;
}

/** Every talk in a tree, with its path, those a node holds before those deeper down. */
export function talksIn(node: Json, path: Path = []): Talk[] {
  const talks = directTalks(node, path);
  for (const [step, child] of children(node)) talks.push(...talksIn(child, [...path, step]));
  return talks;
}

export const linesOf = (talk: JsonGroup): JsonGroup[] => isList(talk.lines) ? talk.lines.filter(isObject) : [];
