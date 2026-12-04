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
import { get, isObject } from '../src/json.ts';
import { at } from '../src/path.ts';
import { Reader } from '../src/reader.ts';
import { ask, changedText, helpText, pageText, talkLines, talkText, type Style } from '../src/terminal.ts';
import type { Json, JsonGroup, Path } from '../src/types.ts';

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
  const plainArgs = given.filter((_word, index) => index !== tokenAt && index !== tokenAt + 1);
  const server = plainArgs[0];
  if (server === undefined) {
    process.stderr.write('Give a server: an HTTP address, or the path of a Unix domain socket.\n  node node/terminal.ts http://127.0.0.1:8787 /orders --token customer\n');
    process.exit(2);
  }
  const screen = process.stdout.isTTY === true;
  const style: Style = screen && process.env.NO_COLOR === undefined ? (kind, text) => `${CODES[kind]?.[0] ?? ''}${text}${CODES[kind]?.[1] ?? ''}` : (_kind, text) => text;

  const reader = new Reader(httpSeated(nodeSend(server), token === undefined ? {} : { authorization: `Bearer ${token}` }), plainArgs[1] ?? '/');
  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: screen });
  // Lines are taken from now on, so that none piped in is lost while the first page is read.
  const typed = lines[Symbol.asyncIterator]();
  const behind: string[] = [];
  let talk: { readonly path: Path; readonly name: string } | undefined;
  let printed: JsonGroup | undefined;
  const heard = new Set<string>();
  // Lines said here that a pipe already shows as typed, so that the talk does not print them twice.
  const echoed: string[] = [];
  let generation = 0;
  let running = true;
  // While a typed line is handled, the prompt is put back once, when it is done.
  let handling = false;

  /** Writes text above the line being typed, and puts the prompt back under it. */
  const say = (text: string): void => {
    if (screen) {
      process.stdout.write(`\r\x1b[K${text}\n`);
      if (!handling) lines.prompt(true);
    } else process.stdout.write(`${text}\n`);
  };
  const setPrompt = (): void => { lines.setPrompt(talk === undefined ? '> ' : `${style('speaker', 'You>')} `); };
  const talkNode = (): JsonGroup | undefined => {
    if (talk === undefined || reader.tree === undefined) return undefined;
    const node = at(reader.tree, talk.path);
    return isObject(node) ? node : undefined;
  };

  /** The page or the talk printed whole. */
  const draw = (): void => {
    if (reader.tree === undefined) return;
    printed = reader.tree;
    const node = talkNode();
    if (talk !== undefined && node !== undefined) {
      for (const line of talkLines(node)) heard.add(line.id);
      say(talkText(talk.name, node, style));
    } else say(pageText(reader.address, reader.tree, style));
  };

  /** What changed since the page or the talk was last printed. */
  const refresh = (): void => {
    if (reader.tree === undefined || printed === undefined || reader.tree === printed) return;
    const before = printed;
    printed = reader.tree;
    const node = talkNode();
    if (talk !== undefined && node !== undefined) {
      const own = new Set(((get(node, 'lines') as Json[] | undefined) ?? []).filter(line => isObject(line) && get(line, 'own') === true).map(line => String(get(line as JsonGroup, 'id'))));
      for (const line of talkLines(node, style)) if (!heard.has(line.id)) {
        heard.add(line.id);
        if (own.has(line.id) && echoed.length > 0) {
          echoed.shift();
          continue;
        }
        say(line.text);
      }
      return;
    }
    const text = changedText(before, reader.tree, style);
    if (text !== undefined) say(text);
  };

  /** Opens an address and prints it, or says why it cannot be read. */
  const open = async (address: string, remember = true): Promise<void> => {
    if (remember && reader.tree !== undefined) behind.push(reader.address);
    generation++;
    talk = undefined;
    heard.clear();
    setPrompt();
    reader.open(address);
    const seen = await reader.read();
    if (seen.refusal !== undefined) say(style('refusal', seen.refusal.sentence));
    else draw();
  };

  /** Reads the scene again and again, each read held until something changes, and prints what changed. */
  const follow = async (): Promise<void> => {
    while (running) {
      const mine = generation;
      try {
        if (reader.tree === undefined) {
          await new Promise(resolve => setTimeout(resolve, 500));
          continue;
        }
        await reader.read({ wait: 25 });
        if (mine === generation) refresh();
      } catch (error) {
        say(style('refusal', `The server could not be read: ${error instanceof Error ? error.message : String(error)}`));
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
  };

  const confirm = (question: string): Promise<boolean> => new Promise(resolve => {
    lines.question(`${question} `, answer => resolve(/^y(es)?$/i.test(answer.trim())));
  });

  const act = async (path: Path, input: JsonGroup, destroy: boolean): Promise<void> => {
    if (destroy && screen && !(await confirm('This cannot be undone. Do it? (yes/no)'))) return say('Nothing was done.');
    const answer = await reader.act(path, input);
    if (!answer.taken) {
      const issues = answer.issues === undefined ? '' : `\n${Object.entries(answer.issues).map(([name, sentence]) => `  ${name}: ${sentence}`).join('\n')}`;
      return say(style('refusal', `${answer.issues === undefined ? answer.sentence : 'The arguments do not fit.'}${issues}`));
    }
    if (answer.moved !== undefined) {
      behind.push(reader.address);
      generation++;
      talk = undefined;
      setPrompt();
      await reader.read();
      return draw();
    }
    if (answer.value !== undefined) say(style('dim', `It gave ${JSON.stringify(answer.value)}.`));
    if (reader.tree === undefined || answer.changes === undefined) await reader.read();
    refresh();
  };

  const handle = async (line: string): Promise<void> => {
    if (line.trim() === '') return;
    const tree = reader.tree ?? {};
    if (talk !== undefined && !line.trim().startsWith('/') && !line.trim().startsWith(':')) {
      // In a talk, a line with no `/` is said in it.
      if (screen) process.stdout.write('\x1b[1A\r\x1b[K');
      else echoed.push(line.trim());
      return act([...talk.path, 'say'], { line: line.trim() }, false);
    }
    const asked = ask(line, tree);
    if ('problem' in asked) return say(style('refusal', asked.problem));
    if ('say' in asked) return say(style('refusal', 'A line here starts with / for a command or : for the terminal. :help lists them.'));
    if ('open' in asked) return open(asked.open);
    if ('talk' in asked) {
      talk = { path: asked.talk, name: asked.name };
      heard.clear();
      setPrompt();
      return draw();
    }
    if ('act' in asked) return act(asked.act, asked.input, asked.destroy);
    switch (asked.own) {
      case 'open':
        return asked.words[0] === undefined ? say(style('refusal', ':open takes an address, such as :open /orders.')) : open(asked.words[0]);
      case 'back':
        if (talk !== undefined) {
          talk = undefined;
          setPrompt();
          return draw();
        }
        return behind.length === 0 ? say(style('refusal', 'There is nothing to go back to.')) : open(behind.pop() as string, false);
      case 'redraw':
        return draw();
      case 'help':
        return say(helpText(reader.tree, style));
      case 'quit':
        running = false;
        lines.close();
        return;
      default:
        return say(style('refusal', `The terminal has no :${asked.own}. :help lists what it has.`));
    }
  };

  setPrompt();
  await open(reader.address, false);
  void follow();
  if (screen) lines.prompt();
  for (;;) {
    const next = await typed.next();
    if (next.done === true) break;
    if (!screen) process.stdout.write(`${talk === undefined ? '>' : 'You>'} ${next.value}\n`);
    handling = true;
    await handle(next.value);
    handling = false;
    if (!running) break;
    if (screen) lines.prompt();
  }
  // The input ended: work under way is waited for, and what it changed printed, before the face leaves.
  if (running && reader.busy) {
    await reader.read({ settled: true, wait: 30 });
    refresh();
  }
  running = false;
  process.exit(0);
}

void main();

