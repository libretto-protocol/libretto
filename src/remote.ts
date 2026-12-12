/**
 * An app reached over a transport: the protocol, made of the `messages` binding's messages (messages.ts). It reads the
 * scene list once, as it connects, so that objects have a function for each scene; `$open(address)` reaches any.
 *
 * A connection carries one message and gives back its answer. One that stays open (stdio) also brings what the server
 * sends unasked, so a watch is the server's, and tells what others change. One that does not (HTTP) cannot be sent
 * anything, and a server may offer no watch over one that does (it answers `watch` with `error`): there a watch is
 * kept on this side (watched.ts). Its scene is followed with held reads (follow.ts), read again after each action
 * taken through this app, and read again on `changed()`.
 */
import type { HTTPClientOptions } from './bindings.ts';
import { isObject } from './json.ts';
import type { Protocol, Watcher } from './scenes.ts';
import { completed } from './watched.ts';
import type { SceneShape } from './shape.ts';
import type { ActAnswer, CheckAnswer, JsonGroup, ReadAnswer, Signal } from './types.ts';

/** A transport's side of a remote app: one message sent, and its answer. */
export type Connection<Context> = {
  /**
   * Sends one message and answers what comes back for it: as one context where the transport carries one, or as none,
   * for what no scene is read for (the scene list and the shapes). Once `signal` aborts, the call stops waiting for
   * its answer and rejects with the signal's reason.
   */
  readonly call: (context: { readonly value: Context } | undefined, message: JsonGroup, signal?: Signal) => Promise<JsonGroup>;
  /** Where the connection stays open: hands each message the server sends unasked to `notice`. */
  readonly listen?: (notice: (message: JsonGroup) => void) => void;
  /** Ends the connection. */
  readonly close: () => Promise<void>;
};

/** A message's answer, or the binding's error as an Error. */
const answerOf = (answer: JsonGroup): JsonGroup => {
  if (typeof answer.error === 'string') throw new Error(answer.error);
  const { id: _id, ...rest } = answer;
  return rest;
};

/** The protocol of an app on the other side of a connection. */
export async function remoteOf<Context>(connection: Connection<Context>): Promise<Protocol<Context>> {
  const ask = async (context: Context, message: JsonGroup, signal?: Signal): Promise<JsonGroup> => answerOf(await connection.call({ value: context }, message, signal));
  const scenes = answerOf(await connection.call(undefined, { scenes: {} })).scenes as unknown as Protocol<Context>['scenes'];

  // The watches, each with the version it was last told. Where the server watches, a watch is named by its message's
  // id; a notice that comes before the watch's own answer is newer than it, and the answer is then not told.
  type Watch = { readonly context: Context; readonly address: string; readonly watcher: Watcher; told: string | undefined; named?: string };
  const watches = new Set<Watch>();
  const byName = new Map<string, Watch>();
  const tell = (watch: Watch, answer: ReadAnswer): void => {
    const version = 'version' in answer ? answer.version : undefined;
    if (!watches.has(watch) || version === watch.told) return;
    watch.told = version;
    watch.watcher(answer);
  };
  let watched = 0;
  const shape = async (): Promise<readonly SceneShape[]> => answerOf(await connection.call(undefined, { shape: {} })).shape as unknown as readonly SceneShape[];
  // A read withdrawn stops waiting here. Over HTTP its request is ended; the messages binding has no word for it, so
  // over stdio the server holds the read on, to its time or to the end of its input.
  const read: Protocol<Context>['read'] = (context, request, signal) => ask(context, { read: request as unknown as JsonGroup }, signal) as unknown as Promise<ReadAnswer>;
  const check: Protocol<Context>['check'] = (context, request) => ask(context, { check: request as unknown as JsonGroup }) as unknown as Promise<CheckAnswer>;
  const act: Protocol<Context>['act'] = (context, request) => ask(context, { act: request as unknown as JsonGroup }) as unknown as Promise<ActAnswer>;

  // Where the server cannot send what changed, the watches are kept here and follow their scenes (watched.ts).
  if (connection.listen === undefined) return completed({ scenes, shape, read, act, check, close: connection.close });
  // Where it can, but answers a watch with `error`, it offers none: from then on the watches are kept here too.
  const kept = completed({ scenes, shape, read, act, check });
  let unwatched = false;
  connection.listen(notice => {
    const watch = byName.get(JSON.stringify(notice.watch));
    if (watch === undefined) return;
    const { watch: _watch, ...answer } = notice;
    tell(watch, answer as unknown as ReadAnswer);
  });

  let rereading: Promise<void> = Promise.resolve();
  const reread = (): Promise<void> => {
    const run = async (): Promise<void> => {
      await Promise.all([...watches].map(async each => tell(each, await read(each.context, { address: each.address }))));
    };
    rereading = rereading.then(run, run);
    return rereading;
  };

  return {
    scenes,
    shape,
    read,
    check,
    act: (context, request) => unwatched ? kept.act(context, request) : act(context, request),

    async watch(context, request, watcher, failed) {
      if (unwatched) return kept.watch(context, request, watcher, failed);
      const watch: Watch = { context, address: request.address, watcher, told: undefined };
      watches.add(watch);
      const id = `watch-${++watched}`;
      const named = JSON.stringify(id);
      watch.named = named;
      byName.set(named, watch);
      const answer = await connection.call({ value: context }, { id, watch: { address: request.address } });
      if ('error' in answer) {
        watches.delete(watch);
        byName.delete(named);
        unwatched = true;
        return kept.watch(context, request, watcher, failed);
      }
      const { id: _id, ...first } = answer;
      if (watch.told === undefined) tell(watch, first as unknown as ReadAnswer);
      // A scene that is not there is told once, and not watched.
      if (!('version' in first)) {
        watches.delete(watch);
        byName.delete(named);
        return () => {};
      }
      return () => {
        if (!watches.delete(watch)) return;
        byName.delete(named);
        void connection.call({ value: context }, { unwatch: { watch: id } }).catch(() => {});
      };
    },

    changed: async () => {
      await reread();
      await kept.changed();
    },

    async close() {
      await kept.close();
      watches.clear();
      byName.clear();
      await connection.close();
    },
  };
}

/** A POST and its response: the platform's `fetch`, which every browser and Node have, or Node's own over a Unix socket. */
export type Post = (url: string, init: { method: 'POST'; headers: { [name: string]: string }; body: string; signal?: Signal }) => Promise<{ readonly status: number; text(): Promise<string> }>;

/** Messages over HTTP: one message a POST to `url`, its answer the response's body. */
export function httpConnection<Context>(url: string, headers: HTTPClientOptions<Context>['headers'], post?: Post): Connection<Context> {
  const fetch = post ?? (globalThis as unknown as { fetch: Post }).fetch;
  let sent = 0;
  return {
    async call(context, message, signal) {
      const extra = typeof headers === 'function' ? context && headers(context.value) : headers;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...extra },
        body: JSON.stringify({ id: ++sent, ...message }),
        ...(signal === undefined ? {} : { signal }),
      });
      const text = await response.text();
      let answer: unknown;
      try {
        answer = JSON.parse(text);
      } catch {
        throw new Error(`${url} answered ${response.status}, not with a message: ${text.slice(0, 200)}`);
      }
      if (!isObject(answer)) throw new Error(`${url} answered ${response.status}, not with a message.`);
      return answer;
    },
    close: async () => {},
  };
}
