/**
 * The terminal presenter on Node: a person reads an app in a terminal and acts in it by typing. `libretto <target>
 * engage terminal` runs it. The page is printed when it opens, and what changes is printed as it changes, above the
 * line being typed. Typed lines are handled one after another, so lines piped in play as a script, each echoed after
 * its prompt; when the input ends, the terminal leaves.
 */
import { clearScreenDown, createInterface, cursorTo, moveCursor } from 'node:readline';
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
export async function runTerminal<Context>(app: SessionApp<Context>, context: Context, address: string | undefined, look: TerminalLook = {}, refresh?: () => Promise<void>): Promise<void> {
  const screen = process.stdout.isTTY === true && process.stdin.isTTY === true;
  const style: Style = screen && process.env.NO_COLOR === undefined ? (kind, text) => `${CODES[kind]?.[0] ?? ''}${text}${CODES[kind]?.[1] ?? ''}` : (_kind, text) => text;

  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: screen });
  // Lines are taken from now on, so that none piped in is lost while the first page is read.
  const typed = lines[Symbol.asyncIterator]();
  // While a typed line is handled, the prompt is put back once, when it is done.
  let handling = true;
  let confirming = false;
  const deferred: string[] = [];
  const dumb = process.env.TERM === 'dumb';
  const prompt = (): void => {
    lines.prompt(true);
    if (dumb && lines.line) process.stdout.write(lines.line + '\b'.repeat(lines.line.length - lines.cursor));
  };
  // Text is written above the line being typed, and the prompt put back under it.
  const say = (text: string): void => {
    if (confirming) { deferred.push(text); return; }
    if (!screen || handling) { process.stdout.write(text + '\n'); return; }
    const rows = dumb ? 0 : lines.getCursorPos().rows;
    if (rows) moveCursor(process.stdout, 0, -rows);
    cursorTo(process.stdout, 0);
    clearScreenDown(process.stdout);
    // Readline redraws from the cursor's previous wrapped row.
    process.stdout.write(text + '\n' + '\n'.repeat(rows));
    prompt();
  };

  const session = new Session(app, context, address ?? '/', {
    say, prompt: value => lines.setPrompt(value),
    ...(screen ? { confirm: (question: string) => new Promise<boolean>(resolve => {
      confirming = true;
      lines.question(question + ' ', answer => {
        confirming = false;
        for (const text of deferred.splice(0)) say(text);
        resolve(/^y(es)?$/i.test(answer.trim()));
      });
    }) } : {}),
    style,
  }, look);

  lines.setPrompt('> ');
  if (address === undefined) say('Use :open with a concrete scene address.');
  else await session.start();
  handling = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function poll(): Promise<void> {
    try { if (session.inTalk) await refresh?.(); }
    catch (error) { if (session.running) say(String(error)); }
    if (session.running) timer = setTimeout(poll, 1000);
  }
  if (refresh) timer = setTimeout(poll, 1000);
  if (screen) prompt();
  try {
    for (;;) {
      const next = await typed.next();
      if (next.done === true) break;
      if (!screen) process.stdout.write(session.prompt + next.value + '\n');
      handling = true;
      try {
        await session.handle(next.value);
      } catch (error) {
        say(style('refusal', error instanceof Error ? error.message : String(error)));
      }
      handling = false;
      if (!session.running) break;
      if (screen) prompt();
    }
  } finally {
    clearTimeout(timer);
    session.close();
    lines.close();
  }
}
