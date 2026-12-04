/**
 * The terminal face: a person reads any Libretto app in a terminal and acts in it by typing.
 *
 *     node node/terminal.ts <server> [address] [--token <token>]
 *     node node/terminal.ts --mcp "<command>" [address] [--revision <revision>]
 *
 * `<server>` is an HTTP address, such as http://127.0.0.1:8787, or the path of a Unix domain socket. `--token` is sent
 * as `Authorization: Bearer <token>`. With `--mcp` the server is a program that speaks the Model Context Protocol
 * over its input and output, as a model's host would start it: the face starts it, reads the app through the same
 * four tools a model is given, and asks the person here whatever the server asks of them. The face opens the address, `/` where none is given, prints the page, and then
 * prints what changes as it changes, while it waits for a line. Typed lines are read one after another, so a list of
 * lines piped in plays as a script; when the input ends, the face waits for any work under way and leaves.
 */
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createInterface } from 'node:readline';
import { httpSeated, type HttpRequest, type HttpResponse } from '../src/http.ts';
import { mcpSeated } from '../src/mcp-reader.ts';
import { Session } from '../src/session.ts';
import { answerQuestion, type Answered, type Style } from '../src/terminal.ts';
import type { Seated } from '../src/types.ts';
import { startProgram, type Program } from './stdio.ts';

/** One request over HTTP, to an address or over a Unix domain socket. */
export function nodeSend(server: string): (request: HttpRequest) => Promise<HttpResponse> {
  const web = /^https?:\/\//.test(server);
  const base = web ? new URL(server) : undefined;
  return request => new Promise((resolve, reject) => {
    const make = base?.protocol === 'https:' ? httpsRequest : httpRequest;
    const headers: { [name: string]: string } = {};
    for (const [name, value] of Object.entries(request.headers)) if (value !== undefined) headers[name] = value;
    const asked = make({
      ...(base === undefined ? { socketPath: server } : { hostname: base.hostname, port: base.port, protocol: base.protocol }),
      path: `${base === undefined ? '' : base.pathname.replace(/\/$/, '')}${request.target}`,
      method: request.method,
      headers,
    }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { body += chunk; });
      response.on('end', () => {
        const back: { [name: string]: string } = {};
        for (const [name, value] of Object.entries(response.headers)) if (typeof value === 'string') back[name] = value;
        resolve({ status: response.statusCode ?? 0, headers: back, body });
      });
    });
    asked.on('error', reject);
    asked.end(request.body);
  });
}

const CODES: { readonly [kind: string]: readonly [string, string] } = {
  heading: ['\x1b[1m', '\x1b[22m'],
  command: ['\x1b[33m', '\x1b[39m'],
  dim: ['\x1b[2m', '\x1b[22m'],
  speaker: ['\x1b[1;35m', '\x1b[22;39m'],
  refusal: ['\x1b[31m', '\x1b[39m'],
};

async function main(): Promise<void> {
  // The words given: those that follow `--token`, `--mcp` and `--revision` are theirs, and the rest are the server and the address.
  const flags: { [name: string]: string | undefined } = {};
  const plainArgs: string[] = [];
  for (let index = 2; index < process.argv.length; index++) {
    const word = process.argv[index] as string;
    if (word === '--token' || word === '--mcp' || word === '--revision') flags[word.slice(2)] = process.argv[++index];
    else plainArgs.push(word);
  }
  const { token, mcp: command } = flags;
  const server = command === undefined ? plainArgs.shift() : undefined;
  if (server === undefined && command === undefined) {
    process.stderr.write('Give a server: an HTTP address, the path of a Unix domain socket, or with --mcp a program that speaks the Model Context Protocol.\n  node node/terminal.ts http://127.0.0.1:8787 /orders --token customer\n  node node/terminal.ts --mcp "node examples/shop/stdio.ts" /orders\n');
    process.exit(2);
  }
  const screen = process.stdout.isTTY === true;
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

  // A question the server asks of the person (bindings/mcp.md section 7a) is asked here, one at a time. Its lines are
  // typed like any other: handed over by the loop below while it waits for a line, and read here at any other time
  // (while a typed line is being handled, or before the first page is read).
  let base = '> ';
  let waiting = false;
  let wanting: ((line: string | undefined) => void) | undefined;
  let asking: Promise<unknown> = Promise.resolve();
  const line = async (prompt: string): Promise<string | undefined> => {
    if (screen) {
      lines.setPrompt(prompt);
      lines.prompt(true);
    } else process.stdout.write(prompt);
    const typedLine = waiting
      ? await new Promise<string | undefined>(resolve => { wanting = resolve; })
      : await typed.next().then(next => next.done === true ? undefined : next.value);
    if (!screen) process.stdout.write(`${typedLine ?? ''}\n`);
    lines.setPrompt(base);
    return typedLine;
  };
  const ask = (question: { readonly message: string; readonly requestedSchema: { readonly [name: string]: unknown } }): Promise<Answered> => {
    const answered = asking.then(() => answerQuestion(question as Parameters<typeof answerQuestion>[0], { say, line }, style));
    asking = answered.catch(() => undefined);
    return answered;
  };

  let program: Program | undefined;
  let seated: Seated;
  if (command !== undefined) {
    program = startProgram(command, { errors: text => say(style('dim', text)) });
    void program.exited.then(code => {
      say(style('refusal', `The server's program ended${code === null || code === 0 ? '' : ` with code ${code}`}.`));
      process.exit(code === 0 ? 0 : 1);
    });
    seated = mcpSeated(program, { ...(flags.revision === undefined ? {} : { revision: flags.revision }), client: { name: 'libretto-terminal', version: '0.1.0' }, ask });
  } else seated = httpSeated(nodeSend(server as string), token === undefined ? {} : { authorization: `Bearer ${token}` });

  const session = new Session(seated, plainArgs[0] ?? '/', {
    say,
    ...(screen ? { confirm: (question: string) => new Promise<boolean>(resolve => { lines.question(`${question} `, answer => resolve(/^y(es)?$/i.test(answer.trim()))); }) } : {}),
    pause: milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
    style,
    prompt: inTalk => {
      base = inTalk ? `${style('speaker', 'You>')} ` : '> ';
      lines.setPrompt(base);
    },
  });

  lines.setPrompt('> ');
  await session.start();
  if (screen) lines.prompt();
  for (;;) {
    waiting = true;
    const next = await typed.next();
    waiting = false;
    // A question is waiting for this line.
    if (wanting !== undefined) {
      const give = wanting;
      wanting = undefined;
      give(next.done === true ? undefined : next.value);
      if (next.done === true) break;
      if (screen) lines.prompt();
      continue;
    }
    if (next.done === true) break;
    if (!screen) process.stdout.write(`${session.inTalk ? 'You>' : '>'} ${next.value}\n`);
    // On a screen, a line said in a talk is taken off as typed and printed once as the talk has it.
    if (screen && session.inTalk && !/^[/:]/.test(next.value.trim())) process.stdout.write('\x1b[1A\r\x1b[K');
    handling = true;
    await session.handle(next.value, !screen);
    handling = false;
    if (!session.running) break;
    if (screen) lines.prompt();
  }
  // The input ended: work under way is waited for, and what it changed printed, before the face leaves.
  await session.settle();
  session.running = false;
  lines.close();
  program?.close();
  process.exit(0);
}

void main();

