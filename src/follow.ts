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
import type { ReadAnswer, ReadRequest, Signal, Whole } from './types.ts';

/** How long a read is asked to be held, in seconds: a server holds it for as long as it allows, at most this. */
export const HOLD = 30;

/** The least time between two reads where the server answers at once, in milliseconds. */
export const QUIET = 1000;

/** The engine's timer and its `AbortController`, where it has them. In a bare engine with none, a scene is not followed. */
const engine = globalThis as {
  setTimeout?: (run: () => void, ms: number) => unknown;
  clearTimeout?: (timer: unknown) => void;
  AbortController?: new () => { readonly signal: Signal; abort(): void };
};

/**
 * Follows `address` until the returned function is called, which also withdraws the read still out. `told` is what
 * the watcher was last told, whole, or undefined where that was no tree; `tell` tells the watcher a new answer, never
 * a difference. A read that fails, or a `tell` that throws, fails the round: it is tried again a second later, not
 * held, and `failed` is told the error, once until a round succeeds again.
 */
export function follow<Context>(
  read: (context: Context, request: ReadRequest, signal?: Signal) => Promise<ReadAnswer>,
  context: Context, address: string,
  told: () => Whole | undefined,
  tell: (answer: Exclude<ReadAnswer, { readonly changes: unknown }>) => void,
  failed?: (error: unknown) => void,
): () => void {
  if (engine.setTimeout === undefined || engine.clearTimeout === undefined || engine.AbortController === undefined) return () => {};
  let going = true;
  let wake: (() => void) | undefined;
  let timer: unknown;
  const withdraw = new engine.AbortController();
  const pause = (ms: number): Promise<void> => new Promise(resolve => {
    wake = resolve;
    timer = engine.setTimeout!(resolve, ms);
  });

  // One round: a read, and what its answer tells. It throws where the read fails or the watcher throws. After a failure
  // the read is not held, so that one that succeeds says so at once, and a failure after it is told again.
  const round = async (hold: boolean): Promise<void> => {
    const from = told();
    const started = Date.now();
    const rest = async (): Promise<void> => {
      const left = QUIET - (Date.now() - started);
      if (left > 0 && going) await pause(left);
    };
    const readWhole = async (): Promise<void> => {
      await rest();
      if (!going) return;
      const whole = await read(context, { address }, withdraw.signal);
      if (going && !('changes' in whole)) tell(whole);
    };
    const answer = await read(context, from === undefined ? { address } : { address, since: from.version, ...(hold ? { wait: HOLD } : {}) }, withdraw.signal);
    if (!going) return;
    if (!('changes' in answer)) {
      tell(answer);
      // A refusal or another address has no version to hold a read from. A whole answer to a read that named a
      // version comes from a server that does not answer differences, and may not hold reads either.
      if (!('version' in answer) || from !== undefined) await rest();
      return;
    }
    // A difference from a version this read did not name does not fit, and the scene is read whole (spec 5.3).
    if (answer.since !== from?.version) return readWhole();
    const now = told();
    // Something newer was told while this read was out: read again from it.
    if (now === undefined || now.version !== from.version) return;
    if (answer.version === answer.since) return rest();
    const next = apply(now.tree, answer.changes);
    if (next.ok) tell({ version: answer.version, tree: next.value, ...(answer.busy ? { busy: true } : {}) });
    // A difference that does not fit is dropped, and the scene read whole (spec 5.3).
    else await readWhole();
  };

  // The loop never rejects: every failure is caught here, and only `failed` hears of it.
  const loop = async (): Promise<void> => {
    let failing = false;
    while (going) {
      try {
        await round(!failing);
        failing = false;
      } catch (error) {
        if (!going) return;
        if (!failing) {
          failing = true;
          try { failed?.(error); } catch { /* a watcher's own trouble is not the following's */ }
        }
        await pause(QUIET);
      }
    }
  };
  void loop();

  return () => {
    going = false;
    engine.clearTimeout!(timer);
    wake?.();
    withdraw.abort();
  };
}
