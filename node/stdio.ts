/**
 * The Model Context Protocol over a process's input and output: each message is one line of JSON text. A host starts
 * the server as a program, writes its requests to the program's input and reads the answers from its output.
 *
 * This is the one part of the library that needs Node, so it is an entry of its own, outside `src`, and nothing else
 * imports it. It knows nothing of the binding: it is given a function that answers one message, which the binding's
 * `handle` is once the seat is said. A process serves one seat, chosen when it is started.
 *
 * Nothing but the protocol's messages is written to the output. What a person should read goes to the error stream.
 */
import { createInterface } from 'node:readline';
import type { Json } from '../src/types.ts';

export type StdioOptions = {
  /** Where messages come from. The process's own input where it is not given. */
  readonly input?: NodeJS.ReadableStream;
  /** Where answers go. The process's own output where it is not given. */
  readonly output?: NodeJS.WritableStream;
};

/**
 * Serves one seat over input and output until the input ends. Messages are answered as they come and not one after
 * another, so a read that the server holds does not keep the next request waiting. It answers once the input has
 * ended and every request that came has been answered.
 */
export function serveStdio(handle: (message: Json) => Promise<Json | undefined>, options: StdioOptions = {}): Promise<void> {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const write = (message: Json): void => { output.write(`${JSON.stringify(message)}\n`); };
  const pending = new Set<Promise<void>>();

  const take = async (line: string): Promise<void> => {
    let message: Json;
    try {
      message = JSON.parse(line) as Json;
    } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: a message is one line of JSON.' } });
      return;
    }
    let answer: Json | undefined;
    try {
      answer = await handle(message);
    } catch (error) {
      const id = message !== null && typeof message === 'object' && !Array.isArray(message) ? (message as { readonly id?: Json }).id : undefined;
      if (id === undefined || id === null) return;
      answer = { jsonrpc: '2.0', id, error: { code: -32603, message: error instanceof Error ? error.message : 'The server failed.' } };
    }
    if (answer !== undefined) write(answer);
  };

  return new Promise<void>(resolve => {
    const lines = createInterface({ input, crlfDelay: Infinity });
    lines.on('line', line => {
      if (line.trim() === '') return;
      const taken = take(line);
      pending.add(taken);
      void taken.finally(() => pending.delete(taken));
    });
    lines.on('close', () => { void Promise.allSettled([...pending]).then(() => resolve()); });
  });
}
