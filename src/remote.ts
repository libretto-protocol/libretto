/**
 * An app reached over a transport: the protocol, made of the `messages` binding's messages (messages.ts). It reads the
 * scene list once, as it connects, so that objects have a function for each scene; `$open(address)` reaches any.
 *
 * A connection carries one message and gives back its answer. One that stays open (stdio) also brings what the server
 * sends unasked, so a watch is the server's, and tells what others change. One that does not (HTTP) cannot be sent
 * anything, so a watch is kept here: its scene is read again after each action taken through this app, and on
 * `changed()`.
 */
import { isObject } from './json.ts';
import type { Protocol, Watcher } from './scenes.ts';
import type { SceneShape } from './shape.ts';
import type { ActAnswer, CheckAnswer, JsonGroup, ReadAnswer } from './types.ts';

/** A transport's side of a remote app: one message sent, and its answer. */
export type Connection<Context> = {
  /**
   * Sends one message and answers what comes back for it: as one context where the transport carries one, or as none,
   * for what no scene is read for (the scene list and the shapes).
   */
  readonly call: (context: { readonly value: Context } | undefined, message: JsonGroup) => Promise<JsonGroup>;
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
  const ask = async (context: Context, message: JsonGroup): Promise<JsonGroup> => answerOf(await connection.call({ value: context }, message));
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
  const pushes = connection.listen !== undefined;
  connection.listen?.(notice => {
    const watch = byName.get(JSON.stringify(notice.watch));
    if (watch === undefined) return;
    const { watch: _watch, ...answer } = notice;
    tell(watch, answer as unknown as ReadAnswer);
  });

  const read = (context: Context, address: string): Promise<ReadAnswer> => ask(context, { read: { address } }) as unknown as Promise<ReadAnswer>;
  let rereading: Promise<void> = Promise.resolve();
  const reread = (): Promise<void> => {
    const run = async (): Promise<void> => {
      await Promise.all([...watches].map(async each => tell(each, await read(each.context, each.address))));
    };
    rereading = rereading.then(run, run);
    return rereading;
  };

  return {
    scenes,
    shape: async () => answerOf(await connection.call(undefined, { shape: {} })).shape as unknown as readonly SceneShape[],
    read: (context, request) => ask(context, { read: request as unknown as JsonGroup }) as unknown as Promise<ReadAnswer>,
    check: (context, request) => ask(context, { check: request as unknown as JsonGroup }) as unknown as Promise<CheckAnswer>,

    async act(context, request) {
      const answer = await ask(context, { act: request as unknown as JsonGroup }) as unknown as ActAnswer;
      // Where the server cannot send what changed, what this app watches is read again here.
      if (!pushes && answer.taken) await reread();
      return answer;
    },

    async watch(context, request, watcher) {
      const watch: Watch = { context, address: request.address, watcher, told: undefined };
      watches.add(watch);
      if (!pushes) {
        tell(watch, await read(context, request.address));
        if (watch.told === undefined) watches.delete(watch);
        return () => { watches.delete(watch); };
      }
      const id = `watch-${++watched}`;
      const named = JSON.stringify(id);
      watch.named = named;
      byName.set(named, watch);
      const answer = await connection.call({ value: context }, { id, watch: { address: request.address } });
      if (typeof answer.error === 'string') {
        watches.delete(watch);
        byName.delete(named);
        throw new Error(answer.error);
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

    changed: reread,

    async close() {
      watches.clear();
      byName.clear();
      await connection.close();
    },
  };
}

/** A POST and its response: the platform's `fetch`, which every browser and Node have, or Node's own over a Unix socket. */
export type Post = (url: string, init: { method: 'POST'; headers: { [name: string]: string }; body: string }) => Promise<{ readonly status: number; text(): Promise<string> }>;

/** Messages over HTTP: one message a POST to `url`, its answer the response's body. */
export function httpConnection<Context>(url: string, headers: ((context: Context) => { readonly [name: string]: string }) | undefined, post?: Post): Connection<Context> {
  const fetch = post ?? (globalThis as unknown as { fetch: Post }).fetch;
  let sent = 0;
  return {
    async call(context, message) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(headers === undefined || context === undefined ? {} : headers(context.value)) },
        body: JSON.stringify({ id: ++sent, ...message }),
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
