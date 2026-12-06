/**
 * Whole trees from a watch. A watch's notice may be the tree whole or a difference from the version told before, and a
 * reader MUST accept either (spec 6.8). A reader that keeps whole trees wraps its watcher here: a difference is
 * applied to the tree last given, and where it cannot be (its `since` is not that version, or it does not fit), the
 * scene is read whole again.
 */
import { apply } from './apply.ts';
import type { ReadAnswer, ReadRequest, Whole } from './types.ts';

/** A read answer with no difference in it: the tree whole, a move, or a refusal. */
export type WholeAnswer = Exclude<ReadAnswer, { readonly changes: unknown }>;

export function wholeAnswers<Context>(
  read: (context: Context, request: ReadRequest) => Promise<ReadAnswer>,
  context: Context, address: string, watcher: (answer: WholeAnswer) => void,
): (answer: ReadAnswer) => void {
  let last: Whole | undefined;
  const give = (answer: ReadAnswer): void => {
    if (!('changes' in answer)) {
      last = 'tree' in answer ? answer : undefined;
      return watcher(answer);
    }
    const next = last?.version === answer.since ? apply(last.tree, answer.changes) : undefined;
    if (next?.ok) {
      last = { version: answer.version, tree: next.value, ...(answer.busy ? { busy: true } : {}) };
      return watcher(last);
    }
    read(context, { address }).then(give, (error: unknown) => {
      last = undefined;
      watcher({ sentence: error instanceof Error ? error.message : String(error) });
    });
  };
  return give;
}
