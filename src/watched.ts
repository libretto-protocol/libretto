/**
 * A protocol someone implements: `read`, `act` and `check` are its own, and the rest may be. What it leaves out is
 * made here, so that every binding and objects work over it:
 *
 * - **No `watch`:** the watches are kept here. A watched scene is read at once, and from then on followed with held
 *   reads (follow.ts), so that what changes later shows as it comes: a reply written after the act that asked for it,
 *   another seat's act. It is also read again after every action taken through this protocol and on `changed()`; a
 *   watcher is told when its version moves, and the watch's `failed` when a read fails. Stopping the watch, or
 *   `close()`, stops the following and withdraws the read it has out with `read`'s `signal`, which the protocol
 *   should honour. A protocol that can tell what changes by itself gives its own `watch`, and `changed` with it.
 * - **No `scenes`:** none are listed. Objects then open scenes by address (`$open`) only.
 * - **No `shape`:** no scene's shape is known ahead.
 * - **No `close`:** closing stops the watches kept here, and nothing else.
 */
import { follow } from './follow.ts';
import type { Protocol, Watcher } from './scenes.ts';
import type { ReadAnswer, ReadRequest, Signal, Whole } from './types.ts';

/** A protocol as someone implements it: the three requests, and whatever else it has. */
export type ProtocolOf<Context> = Pick<Protocol<Context>, 'read' | 'act' | 'check'> & Partial<Omit<Protocol<Context>, 'read' | 'act' | 'check'>>;

/** Whether a value is a protocol: an object with the three requests as functions. */
export const isProtocol = (value: unknown): value is ProtocolOf<unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
  && ['read', 'act', 'check'].every(name => typeof (value as { [name: string]: unknown })[name] === 'function');

/** A whole protocol from one that may leave parts out. */
export function completed<Context>(given: ProtocolOf<Context>): Protocol<Context> {
  const scenes = given.scenes ?? [];
  const shape = given.shape ?? (async () => []);
  if (given.watch !== undefined) {
    return {
      read: given.read, act: given.act, check: given.check, watch: given.watch,
      changed: given.changed ?? (async () => {}),
      scenes, shape,
      close: given.close ?? (async () => {}),
    };
  }

  // The watches, each with the version it was last told, the tree with it, and where it is followed, how to stop.
  // Rereads run one after another, so a watcher is never told an older scene after a newer one.
  type Watch = { readonly context: Context; readonly address: string; readonly watcher: Watcher; told: string | undefined; held?: Whole; stop?: () => void };
  const watches = new Set<Watch>();
  const versionIn = (answer: ReadAnswer): string | undefined => 'version' in answer ? answer.version : undefined;
  const tell = (watch: Watch, answer: ReadAnswer): void => {
    const version = versionIn(answer);
    if (!watches.has(watch) || version === watch.told) return;
    watch.told = version;
    if ('tree' in answer) watch.held = answer;
    else delete watch.held;
    watch.watcher(answer);
  };
  let rereading: Promise<void> = Promise.resolve();
  const reread = (): Promise<void> => {
    const run = async (): Promise<void> => {
      await Promise.all([...watches].map(async each => tell(each, await given.read(each.context, { address: each.address }))));
    };
    rereading = rereading.then(run, run);
    return rereading;
  };

  return {
    read: given.read,
    check: given.check,
    async act(context, request) {
      const answer = await given.act(context, request);
      if (answer.taken) await reread();
      return answer;
    },
    async watch(context, request, watcher, failed) {
      const answer = await given.read(context, { address: request.address });
      // A scene that is not there is told once, and not watched.
      if (versionIn(answer) === undefined) {
        watcher(answer);
        return () => {};
      }
      const watch: Watch = { context, address: request.address, watcher, told: versionIn(answer), ...('tree' in answer ? { held: answer } : {}) };
      watches.add(watch);
      watcher(answer);
      const read = (_: Context, asked: ReadRequest, signal?: Signal): Promise<ReadAnswer> => given.read(context, asked, signal);
      watch.stop = follow(read, context, request.address, () => watch.held, next => tell(watch, next), failed);
      return () => {
        watches.delete(watch);
        watch.stop?.();
      };
    },
    changed: async () => {
      await reread();
      await given.changed?.();
    },
    scenes,
    shape,
    async close() {
      for (const watch of watches) watch.stop?.();
      watches.clear();
      await given.close?.();
    },
  };
}
