/**
 * The terminal face: a person reads any Libretto app in a terminal and acts in it by typing.
 *
 *     node node/terminal.ts <server> [address] [--token <token>]
 *
 * `<server>` is an HTTP address, such as http://127.0.0.1:8787, or the path of a Unix domain socket. `--token` is sent
 * as `Authorization: Bearer <token>`. The face opens the address, `/` where none is given, prints the page, and then
 * prints what changes as it changes, while it waits for a line. Typed lines are read one after another, so a list of
 * lines piped in plays as a script; when the input ends, the face waits for any work under way and leaves.
 */
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createInterface } from 'node:readline';
import { httpSeated, type HttpRequest, type HttpResponse } from '../src/http.ts';
import { Session } from '../src/session.ts';
import type { Style } from '../src/terminal.ts';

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
  const given = process.argv.slice(2);
  const tokenAt = given.indexOf('--token');
  const token = tokenAt >= 0 ? given[tokenAt + 1] : undefined;
  const plainArgs = tokenAt < 0 ? given : given.filter((_word, index) => index !== tokenAt && index !== tokenAt + 1);
  const server = plainArgs[0];
  if (server === undefined) {
    process.stderr.write('Give a server: an HTTP address, or the path of a Unix domain socket.\n  node node/terminal.ts http://127.0.0.1:8787 /orders --token customer\n');
    process.exit(2);
  }
  const screen = process.stdout.isTTY === true;
  const style: Style = screen && process.env.NO_COLOR === undefined ? (kind, text) => `${CODES[kind]?.[0] ?? ''}${text}${CODES[kind]?.[1] ?? ''}` : (_kind, text) => text;

  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: screen });
  // Lines are taken from now on, so that none piped in is lost while the first page is read.
  const typed = lines[Symbol.asyncIterator]();
  // While a typed line is handled, the prompt is put back once, when it is done.
  let handling = false;
  const session = new Session(httpSeated(nodeSend(server), token === undefined ? {} : { authorization: `Bearer ${token}` }), plainArgs[1] ?? '/', {
    // Text is written above the line being typed, and the prompt put back under it.
    say: text => {
      if (screen) {
        process.stdout.write(`\r\x1b[K${text}\n`);
        if (!handling) lines.prompt(true);
      } else process.stdout.write(`${text}\n`);
    },
    ...(screen ? { confirm: (question: string) => new Promise<boolean>(resolve => { lines.question(`${question} `, answer => resolve(/^y(es)?$/i.test(answer.trim()))); }) } : {}),
    pause: milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
    style,
    prompt: inTalk => { lines.setPrompt(inTalk ? `${style('speaker', 'You>')} ` : '> '); },
  });

  lines.setPrompt('> ');
  await session.start();
  if (screen) lines.prompt();
  for (;;) {
    const next = await typed.next();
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
  process.exit(0);
}

void main();

