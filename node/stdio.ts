/**
 * Messages over a process's input and output: each message is one line of JSON text. A host starts the server as a
 * program, writes its requests to the program's input and reads the answers from its output.
 *
 * It knows nothing of the binding: it is given a function that answers one message, which the binding's handler is
 * once the context is said. A process serves one context, chosen when it is started.
 *
 * Nothing but the protocol's messages is written to the output. What a person should read goes to the error stream.
 */
import { createInterface } from 'node:readline';
import type { Peer } from '../src/mcp.ts';
import type { Json, JsonGroup } from '../src/types.ts';

export type StdioOptions = {
  /** Where messages come from. The process's own input where it is not given. */
  readonly input?: NodeJS.ReadableStream;
  /** Where answers go. The process's own output where it is not given. */
  readonly output?: NodeJS.WritableStream;
  /** What is answered to a line that is not JSON. The Model Context Protocol's parse error where it is not given. */
  readonly unreadable?: () => Json;
};

/** Serving over input and output: `closed` resolves once the input has ended and every message is answered. */
export type StdioServing = { readonly close: () => Promise<void>; readonly closed: Promise<void> };

/**
 * Serves one context over input and output until the input ends, or `close` is called. Messages are answered as they come and not one after
 * another, so a read that the server holds does not keep the next request waiting. It answers once the input has
 * ended, or `close` was called, and every request that came has been answered.
 *
 * `handle` is also given the connection (`Peer`), so that a call by a client of a revision before 2026-07-28 can send
 * a request of its own to the client, such as a question for the person, and wait for the answer. The connection
 * remembers the capabilities the client declared in its `initialize`. A client of revision 2026-07-28 is never sent a
 * request: that revision carries such questions in its answers.
 */
export function serveStdio(handle: (message: Json, peer: Peer) => Promise<Json | undefined>, options: StdioOptions = {}): StdioServing {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const write = (message: Json): void => { output.write(`${JSON.stringify(message)}\n`); };
  const pending = new Set<Promise<void>>();

  // The server's own requests, waiting for the client's answers, by their ids.
  const waiting = new Map<string, { resolve: (result: Json) => void; reject: (error: Error) => void }>();
  let sent = 0;
  let capabilities: JsonGroup | undefined;
  const lines = createInterface({ input, crlfDelay: Infinity });
  let ended = (): void => {};
  const closed = new Promise<void>(resolve => { ended = resolve; });
  const peer: Peer = {
    send: write,
    closed,
    request: (method, params) => new Promise<Json>((resolve, reject) => {
      const id = `libretto-${++sent}`;
      waiting.set(id, { resolve, reject });
      write({ jsonrpc: '2.0', id, method, params });
    }),
    get capabilities() { return capabilities; },
  };
  /** An answer to one of the server's own requests: handed to what waits for it. */
  const answered = (message: { readonly [name: string]: Json | undefined }): boolean => {
    if (typeof message.id !== 'string' || message.method !== undefined || !('result' in message || 'error' in message)) return false;
    const waiter = waiting.get(message.id);
    if (waiter === undefined) return true;
    waiting.delete(message.id);
    const error = message.error as { readonly message?: Json } | undefined;
    if (error !== undefined && error !== null) waiter.reject(new Error(typeof error.message === 'string' ? error.message : 'The client refused the request.'));
    else waiter.resolve(message.result as Json);
    return true;
  };

  const take = async (line: string): Promise<void> => {
    let message: Json;
    try {
      message = JSON.parse(line) as Json;
    } catch {
      write(options.unreadable?.() ?? { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: a message is one line of JSON.' } });
      return;
    }
    if (message !== null && typeof message === 'object' && !Array.isArray(message)) {
      const fields = message as { readonly [name: string]: Json | undefined };
      if (answered(fields)) return;
      // A client of an earlier revision says what it can do once, as it begins.
      if (fields.method === 'initialize' && fields.params !== null && typeof fields.params === 'object' && !Array.isArray(fields.params)) {
        const declared = (fields.params as JsonGroup).capabilities;
        capabilities = declared !== null && typeof declared === 'object' && !Array.isArray(declared) ? declared as JsonGroup : {};
      }
    }
    let answer: Json | undefined;
    try {
      answer = await handle(message, peer);
    } catch (error) {
      const id = message !== null && typeof message === 'object' && !Array.isArray(message) ? (message as { readonly id?: Json }).id : undefined;
      if (id === undefined || id === null) return;
      answer = { jsonrpc: '2.0', id, error: { code: -32603, message: error instanceof Error ? error.message : 'The server failed.' } };
    }
    if (answer !== undefined) write(answer);
  };

  lines.on('line', line => {
    if (line.trim() === '') return;
    const taken = take(line);
    pending.add(taken);
    void taken.finally(() => pending.delete(taken));
  });
  lines.on('close', () => {
    // No answer can come any more to a request of the server's own.
    for (const waiter of waiting.values()) waiter.reject(new Error('The client went before it answered.'));
    waiting.clear();
    void Promise.allSettled([...pending]).then(() => ended());
  });
  return { closed, close: () => { lines.close(); return closed; } };
}
