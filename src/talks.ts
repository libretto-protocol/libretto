import { get, isList, isObject, keysOf } from './json.ts';
import { linkLabel } from './presenter.ts';
import type { Json, JsonGroup, JsonList, Path, Step } from './types.ts';

export type Talk = { key: string; title: string; path: Path; node: JsonGroup };

export function directTalks(group: JsonGroup | JsonList, path: Path): Talk[] {
  const talks: Talk[] = [];
  const add = (node: Json, step: Step) => {
    if (!isObject(node) || node.$ !== 'talk') return;
    const key = String(step);
    talks.push({ key, title: typeof node.title === 'string' ? node.title : linkLabel(key), path: [...path, step], node });
  };
  if (isList(group)) group.forEach((node, index) => add(node, isObject(node) && typeof node.id === 'string' ? node.id : index));
  else for (const key of keysOf(group)) add(get(group, key)!, key);
  return talks;
}

export function talksIn(node: Json, path: Path = []): Talk[] {
  if (!isList(node) && (!isObject(node) || node.$ === 'action')) return [];
  const talks = directTalks(node, path);
  if (isList(node)) node.forEach((child, i) => {
    talks.push(...talksIn(child, [...path, isObject(child) && typeof child.id === 'string' ? child.id : i]));
  });
  else for (const key of keysOf(node)) talks.push(...talksIn(get(node, key)!, [...path, key]));
  return talks;
}

export const linesOf = (talk: JsonGroup): JsonGroup[] => isList(talk.lines) ? talk.lines.filter(isObject) : [];
