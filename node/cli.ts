#!/usr/bin/env node
/**
 * The `libretto` command. `libretto preview <door> <app>` opens an app for a developer: an app is a module whose
 * default export is its list of scenes. The preview reads the types the app's code gives (generator.ts), TypeScript's or
 * those of its defaults, for the scenes' contexts and their actions' inputs.
 *
 *     libretto preview protocol app.ts     a shell where `app` is await libretto(scenes)
 *     libretto preview objects app.ts      a shell where `app` is (await libretto(scenes)).toObjects()
 *     libretto preview http app.ts         an HTTP server: the scenes, Swagger UI, and MCP at /.libretto/mcp
 *     libretto preview messages app.ts     the protocol as JSON messages, one to a line, on input and output
 *     libretto preview mcp app.ts          the Model Context Protocol on this process's input and output
 *     libretto preview all app.ts          the HTTP server, and the objects shell, in one process
 *
 * A door is a binding and a transport together. Every door of one preview reaches the same app, in the same process: what the shell does, HTTP and MCP see. The
 * preview watches the app's files and loads the app again when one changes, its state starting again; `--no-watch`
 * keeps the app as it was first loaded.
 *
 * Over HTTP and MCP every request is made with the context given by `--context`, as JSON; `{}` where it is not given.
 * A host with a `/` in it is a Unix domain socket's path, and the port is then not used. `--base /path` mounts the app
 * under that path; MCP is then under it too, at `/.libretto/mcp`.
 *
 * `libretto types <app> --out <file>` writes the types as JSON, for an app's own server to give `libretto(scenes,
 * { types })`; `--check` fails where the file is no longer what the code says.
 */
import { readFileSync, watch, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { registerHooks } from 'node:module';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { start, type REPLServer } from 'node:repl';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Scene } from '../src/scenes.ts';
import { unreadableOf } from '../src/bindings.ts';
import { http as httpAt, libretto, mcp, messages, resources, type Libretto } from './index.ts';
import { typesOf } from './generator.ts';
import { serveStdio } from './stdio.ts';

const USAGE = `Usage:
  libretto preview <door> <app> [--no-watch]
      doors: protocol, objects, messages, http, mcp, all
      http, all: [--host 127.0.0.1] [--port 8790] [--base /path] [--context '{}']
      messages, mcp: [--context '{}']
  libretto types <app> [--out <file>] [--check]
`;

const fail = (sentence: string): never => {
  process.stderr.write(`${sentence}\n\n${USAGE}`);
  process.exit(2);
};

const { positionals, values } = parseArgs({
  allowPositionals: true,
  allowNegative: true,
  options: {
    host: { type: 'string', default: '127.0.0.1' },
    port: { type: 'string', default: '8790' },
    context: { type: 'string', default: '{}' },
    out: { type: 'string' },
    check: { type: 'boolean', default: false },
    watch: { type: 'boolean', default: true },
    base: { type: 'string', default: '' },
  },
});

const [command] = positionals;

// `libretto types <app>`: what the app's code says of its scenes' types, as JSON, for `libretto(scenes, { types })`.
// With `--check`, nothing is written: it fails where the file is not what the code says now.
if (command === 'types') {
  const app = positionals[1];
  if (app === undefined) fail('Say which app.');
  const text = `${JSON.stringify(typesOf(resolve(app as string)), null, 2)}\n`;
  if (values.check) {
    if (values.out === undefined) fail('--check compares with a file: give it with --out.');
    let was: string | undefined;
    try {
      was = readFileSync(values.out as string, 'utf8');
    } catch {
      was = undefined;
    }
    if (was !== text) {
      process.stderr.write(`${values.out} is not what ${app}'s code says now: run libretto types ${app} --out ${values.out}\n`);
      process.exit(1);
    }
  } else if (values.out !== undefined) writeFileSync(values.out, text);
  else process.stdout.write(text);
  process.exit(0);
}

const [, door, path] = positionals;
if (command !== 'preview' || door === undefined || path === undefined) fail('Say what to preview, and the app.');
if (!['protocol', 'objects', 'messages', 'http', 'mcp', 'all'].includes(door as string)) fail(`There is no door called ${door}: protocol, objects, messages, http, mcp and all are.`);

const entry = resolve(path as string);
const folder = dirname(entry);

// Loading the app again: each time, the app's own files are imported anew, under a version of their address that is
// new; the library and what is under node_modules are not, so a scene is still the library's own `Scene`.
let generation = 0;
const loaded = new Set<string>();
const library = ['src', 'node'].map(each => fileURLToPath(new URL(`../${each}/`, import.meta.url)));
const own = (file: string): boolean =>
  file.startsWith(folder + sep) && !file.includes(`${sep}node_modules${sep}`) && !library.some(each => file.startsWith(each));
registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context);
    if (!found.url.startsWith('file:')) return found;
    const url = new URL(found.url);
    url.search = '';
    const file = fileURLToPath(url);
    if (!own(file)) return found;
    loaded.add(file);
    if (generation === 0) return found;
    url.searchParams.set('libretto', String(generation));
    return { ...found, url: url.href };
  },
});

/** The app as its files say now, with the types its code gives. */
async function load(): Promise<Libretto<unknown>> {
  const module = await import(pathToFileURL(entry).href) as { readonly default?: unknown };
  const scenes = module.default;
  if (!Array.isArray(scenes) || scenes.length === 0 || !scenes.every(each => each instanceof Scene)) {
    throw new Error(`${path} has no list of scenes as its default export, such as \`export default [homeScene]\`.`);
  }
  return await libretto(scenes as Scene[], { types: typesOf(entry) });
}

let app: Libretto<unknown> = await load().catch(error => fail(error instanceof Error ? error.message : String(error)));

/** What changes with the app when it is loaded again: each door's own part. */
const swaps: Array<() => void> = [];
let repl: REPLServer | undefined;

/** A line for the person: above the shell's prompt where there is a shell, else on the error stream. */
const say = (text: string): void => {
  if (repl === undefined) process.stderr.write(`${text}\n`);
  else {
    repl.output.write(`\n${text}\n`);
    repl.displayPrompt(true);
  }
};

if (values.watch) {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const changed = new Set<string>();
  watch(folder, { recursive: true }, (_event, name) => {
    if (name === null) return;
    const file = resolve(folder, name.toString());
    if (!loaded.has(file)) return;
    changed.add(relative(process.cwd(), file));
    clearTimeout(waiting);
    waiting = setTimeout(async () => {
      const files = [...changed].join(', ');
      changed.clear();
      generation++;
      try {
        const was = app;
        app = await load();
        await was.close();
        for (const swap of swaps) swap();
        say(`${files} changed: the app is loaded again, its state started again. A scene opened before is the old one: open it again.`);
      } catch (error) {
        say(`${files} changed, and the app could not be loaded: ${error instanceof Error ? error.message : String(error)}. The app before goes on.`);
      }
    }, 150);
  });
}

/** The context every request over HTTP and MCP is made with, from `--context`. */
function contextOf(given: string): unknown {
  try {
    return JSON.parse(given);
  } catch {
    return fail('--context is JSON, such as \'{"userName": "Ada"}\'.');
  }
}

const MCP = mcp({ name: basename(folder) === '' ? 'libretto' : basename(folder), version: '0' });

/**
 * The HTTP server: the scenes, Swagger UI and MCP, over the app as it is now. Its handlers are made again when the app
 * is, under the same server. MCP is asked first: its path lies under the scene at `/`, as an action's would.
 */
async function http(): Promise<void> {
  const context = contextOf(values.context);
  const handlersOf = () => [
    app.handler(MCP, httpAt({ path: `${values.base}/.libretto/mcp` })),
    app.handler(resources({ swagger: true }), httpAt({ path: values.base })),
  ];
  let handlers = handlersOf();
  swaps.push(() => { handlers = handlersOf(); });
  const server = createServer(async (req: IncomingMessage, res) => {
    const body = (await Array.fromAsync(req.setEncoding('utf8'))).join('');
    const request = { method: req.method ?? 'GET', path: req.url ?? '/', body, headers: req.headers };
    let answer;
    for (const handle of handlers) if ((answer = await handle(context, request)) !== undefined) break;
    if (answer === undefined) return res.writeHead(404).end();
    const [status, headers, said] = answer;
    res.writeHead(status, headers).end(said);
  });
  const socket = values.host.includes('/');
  await new Promise<void>((done, failed) => {
    server.once('error', failed).once('listening', done);
    if (socket) server.listen(values.host);
    else server.listen(Number(values.port), values.host);
  });
  const where = `${socket ? `http://localhost (on ${values.host})` : `http://${values.host}:${values.port}`}${values.base}`;
  const base = socket ? values.base : where;
  process.stdout.write([
    `Scenes: ${app.scenes.map(each => each.address).join(', ')}`,
    `HTTP: ${where}`,
    `Swagger UI: ${base}/.libretto/api`,
    `MCP: ${base}/.libretto/mcp`,
    ...(socket ? [] : [`  claude mcp add --transport http ${MCP.options.name} ${base}/.libretto/mcp`]),
    values.watch ? `Watching ${relative(process.cwd(), folder) || '.'} for changes.` : 'Not watching for changes.',
    '',
  ].join('\n'));
}

/** A shell with one variable, `app`, which is the app as it is now. */
function shell(prompt: string, variable: () => unknown): void {
  repl = start({ prompt: `${prompt}> ` });
  repl.context.app = variable();
  swaps.push(() => { (repl as REPLServer).context.app = variable(); });
  // Tab completes as Node's own shell does, without what every object has: `app.` offers `read` and `act`, not `valueOf`.
  type Done = (error: Error | null, result: [string[], string]) => void;
  const shown = repl as unknown as { completer: (line: string, done: Done) => void };
  const complete = shown.completer;
  // Node's completer takes `await app.inc` for one word; what follows the last `await` is completed instead.
  shown.completer = (line, done) => complete.call(repl, line.replace(/^[^]*\bawait\s+/, ''), (error, [found, part]) =>
    done(error, [ownOnly(found), part]));
}

/** Completions without what every object has. An empty string parts groups of them, and is kept only between two. */
const ownOnly = (found: readonly string[]): string[] => {
  const kept: string[] = [];
  for (const each of found) {
    if (each === '' ? kept.length === 0 || kept.at(-1) === '' : EVERY_OBJECT.has(each.slice(each.lastIndexOf('.') + 1))) continue;
    kept.push(each);
  }
  if (kept.at(-1) === '') kept.pop();
  return kept;
};

const EVERY_OBJECT = new Set(Object.getOwnPropertyNames(Object.prototype));

if (door === 'protocol' || door === 'objects') {
  process.stdout.write(`Scenes: ${app.scenes.map(each => each.address).join(', ')}\n`);
  shell(door, door === 'protocol' ? () => app : () => app.toObjects());
} else if (door === 'http') await http();
else if (door === 'all') {
  await http();
  shell('objects', () => app.toObjects());
} else {
  // Over input and output, only the binding's messages are written to the output. The handler is made again when the
  // app is, under the same input and output.
  const context = contextOf(values.context);
  const binding = door === 'messages' ? messages() : MCP;
  let handle = app.handler(binding);
  swaps.push(() => { handle = app.handler(binding); });
  await serveStdio((message, peer) => handle(context, message, peer), { unreadable: unreadableOf(binding) }).closed;
  process.exit(0);
}
