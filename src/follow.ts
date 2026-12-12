/**
 * Following a scene where no watch is offered (spec 6.1, 6.8): the scene is read again with `since` and `wait`, and
 * each time that read is answered it is sent again, for as long as the scene is followed. What changed is told as the
 * whole tree, a difference applied to the tree last told. A read answered "nothing changed" was held for as long as the
 * server allows, and is simply sent again; one answered at once, by a server that holds no reads, is sent again a
 * second later, so that a reader never spins.
 *
 * A read sent before something newer was told (an act's own read, say) and answered after it is dropped: its `since`
 * is no longer the version told, and the next read starts from the one that is. So an act and a held read that answer
 * together tell the newest version once.
 */
import { apply } from './apply.ts';
import type { ReadAnswer, ReadRequest, Whole } from './types.ts';

/** How long a read is asked to be held, in seconds: a server holds it for as long as it allows, at most this. */
export const HOLD = 30;

/** The least time between two reads where the server answers at once, in milliseconds. */
export const QUIET = 1000;

/** The engine's timer, where it has one. In a bare engine with none, a scene is not followed. */
const timers = globalThis as { setTimeout?: (run: () => void, ms: number) => unknown; clearTimeout?: (timer: unknown) => void };

/**
 * Follows `address` until the returned function is called. `told` is what the watcher was last told, whole, or
 * undefined where that was no tree; `tell` tells the watcher a new answer, never a difference.
 */
export function follow<Context>(
  read: (context: Context, request: ReadRequest) => Promise<ReadAnswer>,
  context: Context, address: string,
  told: () => Whole | undefined,
  tell: (answer: Exclude<ReadAnswer, { readonly changes: unknown }>) => void,
): () => void {
  if (timers.setTimeout === undefined || timers.clearTimeout === undefined) return () => {};
  let going = true;
  let wake: (() => void) | undefined;
  let timer: unknown;
  const pause = (ms: number): Promise<void> => new Promise(resolve => {
    wake = resolve;
    timer = timers.setTimeout!(resolve, ms);
  });

  const loop = async (): Promise<void> => {
    while (going) {
      const from = told();
      const started = Date.now();
      let answer: ReadAnswer;
      try {
        answer = await read(context, from === undefined ? { address } : { address, since: from.version, wait: HOLD });
      } catch {
        // The connection failed or ended: try again a little later, until the following stops.
        if (going) await pause(QUIET);
        continue;
      }
      if (!going) return;
      const rest = async (): Promise<void> => {
        const left = QUIET - (Date.now() - started);
        if (left > 0) await pause(left);
      };
      if (!('changes' in answer)) {
        tell(answer);
        // A refusal or another address has no version to hold a read from, and a server that answers the same tree
        // whole holds no reads.
        if (!('version' in answer) || answer.version === from?.version) await rest();
        continue;
      }
      // A difference from a version this read did not name does not fit, and the scene is read whole (spec 5.3).
      if (answer.since !== from?.version) {
        await rest();
        await readWhole();
        continue;
      }
      const now = told();
      // Something newer was told while this read was out: read again from it.
      if (now === undefined || now.version !== from.version) continue;
      if (answer.version === answer.since) {
        await rest();
        continue;
      }
      const next = apply(now.tree, answer.changes);
      if (next.ok) tell({ version: answer.version, tree: next.value, ...(answer.busy ? { busy: true } : {}) });
      // A difference that does not fit is dropped, and the scene read whole (spec 5.3).
      else await readWhole();
    }
  };
  const readWhole = async (): Promise<void> => {
    try {
      const whole = await read(context, { address });
      if (going && !('changes' in whole)) tell(whole);
    } catch {
      if (going) await pause(QUIET);
    }
  };
  void loop();

  return () => {
    going = false;
    timers.clearTimeout!(timer);
    wake?.();
  };
}
