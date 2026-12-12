import { markOf } from './apply.ts';
import { isList, isObject } from './json.ts';
import { children } from './path.ts';
import { linkLabel } from './presenter.ts';
import type { Json, JsonGroup, Path } from './types.ts';

export type Conversation = { key: string; title: string; path: Path; node: JsonGroup };

/** The conversations a node holds directly: among a group's members, a list's items, or a part's members. */
export function directConversations(node: Json, path: Path): Conversation[] {
  const conversations: Conversation[] = [];
  for (const [step, child] of children(node)) {
    if (markOf(child) !== 'conversation') continue;
    const key = String(step).replace(/^\$/, '');
    const conversation = child as JsonGroup;
    conversations.push({ key, title: typeof conversation.title === 'string' ? conversation.title : linkLabel(key), path: [...path, step], node: conversation });
  }
  return conversations;
}

/** Every conversation in a tree, with its path, those a node holds before those deeper down. */
export function conversationsIn(node: Json, path: Path = []): Conversation[] {
  const conversations = directConversations(node, path);
  for (const [step, child] of children(node)) conversations.push(...conversationsIn(child, [...path, step]));
  return conversations;
}

export const messagesOf = (conversation: JsonGroup): JsonGroup[] => isList(conversation.messages) ? conversation.messages.filter(isObject) : [];
