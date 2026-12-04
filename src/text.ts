/**
 * The three requests carried as JSON text, as a binding carries them: each request is written and read back before
 * the server is asked, and each answer is written and read back before the reader gets it. Nothing but text passes
 * between the two sides, so what works through this works over a transport.
 */
import { readJson, writeJson } from './json.ts';
import type { ActAnswer, CheckAnswer, Json, ReadAnswer, Seated } from './types.ts';

function through<T>(value: unknown, what: string): T {
  const read = readJson(writeJson(value as Json));
  if (!read.ok) throw new Error(`${what} could not be read back. ${read.sentence}`);
  return read.value as T;
}

/** The same three functions, with every request and every answer passed through JSON text. */
export function overText(seated: Seated): Seated {
  return {
    read: async request => through<ReadAnswer>(await seated.read(through(request, 'A read')), 'The answer to a read'),
    act: async request => through<ActAnswer>(await seated.act(through(request, 'An act')), 'The answer to an act'),
    check: async request => through<CheckAnswer>(await seated.check(through(request, 'A check')), 'The answer to a check'),
  };
}
