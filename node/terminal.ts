/**
 * The terminal presenter on Node: a person reads an app in a terminal and acts in it by typing. `libretto <target>
 * engage terminal` runs it. The page is printed when it opens, and what changes is printed as it changes, above the
 * line being typed. Typed lines are handled one after another, so lines piped in play as a script, each echoed after
 * its prompt; when the input ends, the terminal leaves.
 */
import { createInterface } from 'node:readline';
import { Session, type SessionApp, type TerminalLook } from '../terminal/session.ts';
import type { Style } from '../terminal/text.ts';

const CODES: { readonly [kind: string]: readonly [string, string] } = {
  heading: ['\x1b[1m', '\x1b[22m'],
  command: ['\x1b[33m', '\x1b[39m'],
  dim: ['\x1b[2m', '\x1b[22m'],
  speaker: ['\x1b[1;35m', '\x1b[22;39m'],
  refusal: ['\x1b[31m', '\x1b[39m'],
};

/** Runs the terminal on this process's input and output, at `address`, until `:quit` or the input's end. */
export async function runTerminal<Context>(app: SessionApp<Context>, context: Context, address: string | undefined, look: TerminalLook = {}): Promise<void> {
  const screen = process.stdout.isTTY === true && process.stdin.isTTY === true;
  const style: Style = screen && process.env.NO_COLOR === undefined ? (kind, text) => `${CODES[kind]?.[0] ?? ''}${text}${CODES[kind]?.[1] ?? ''}` : (_kind, text) => text;

  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: screen });
  // Lines are taken from now on, so that none piped in is lost while the first page is read.
  const typed = lines[Symbol.asyncIterator]();
  // While a typed line is handled, the prompt is put back once, when it is done.
  let handling = false;
  // Text is written above the line being typed, and the prompt put back under it.
  const say = (text: string): void => {
    if (screen) {
      process.stdout.write(`\r\x1b[K${text}\n`);
      if (!handling) lines.prompt(true);
    } else process.stdout.write(`${text}\n`);
  };

  const session = new Session(app, context, address ?? '/', {
    say,
    ...(screen ? { confirm: (question: string) => new Promise<boolean>(resolve => { lines.question(`${question} `, answer => resolve(/^y(es)?$/i.test(answer.trim()))); }) } : {}),
    style,
  }, look);

  lines.setPrompt('> ');
  if (address === undefined) say('Use :open with a concrete scene address.');
  else await session.start();
  if (screen) lines.prompt();
  for (;;) {
    const next = await typed.next();
    if (next.done === true) break;
    if (!screen) process.stdout.write(`> ${next.value}\n`);
    handling = true;
    try {
      await session.handle(next.value);
    } catch (error) {
      say(style('refusal', error instanceof Error ? error.message : String(error)));
    }
    handling = false;
    if (!session.running) break;
    if (screen) lines.prompt();
  }
  session.close();
  lines.close();
}
