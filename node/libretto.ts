#!/usr/bin/env node
/**
 * The `libretto` command. `libretto preview <door> <app>` opens an app's scenes for a developer: an app is a module
 * whose exports include its scenes, which are taken by the names they are exported under, in that order.
 *
 *     libretto preview calls app.js                    a shell where `app` is toCalls(scenes)
 *     libretto preview live app.js                     a shell where `app` is toLive(scenes)
 *     libretto preview http app.js [--host] [--port]   an HTTP server over toHTTP(scenes)
 *     libretto preview mcp app.js                      the Model Context Protocol over this process's input and output
 *
 * Over HTTP and MCP every request is made with the context given by `--context`, as JSON; `{}` where it is not given.
 * A host with a `/` in it is a Unix domain socket's path, and the port is then not used. Over MCP, the output carries
 * the protocol's messages alone.
 */
import { createServer } from 'node:http';
import { start } from 'node:repl';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Scene, toCalls, toHTTP, toMCP } from '../src/scenes.ts';
import { serveStdio } from './stdio.ts';
import { toLive } from '../src/live.ts';

const USAGE = `Usage:
  libretto preview calls <app>
  libretto preview live <app>
  libretto preview http <app> [--host 127.0.0.1] [--port 8790] [--context '{}']
  libretto preview mcp <app> [--context '{}']
`;

const fail = (sentence: string): never => {
  process.stderr.write(`${sentence}\n\n${USAGE}`);
  process.exit(2);
};

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    host: { type: 'string', default: '127.0.0.1' },
    port: { type: 'string', default: '8790' },
    context: { type: 'string', default: '{}' },
  },
});

const [command, door, path] = positionals;
if (command !== 'preview' || door === undefined || path === undefined) fail('Say what to preview, and the app.');

const module = await import(pathToFileURL(resolve(path as string)).href) as { readonly [name: string]: unknown };
const scenes = Object.values(module).filter((each): each is Scene => each instanceof Scene);
if (scenes.length === 0) fail(`${path} exports no scene.`);

/** The context every request is made with, from `--context`. */
function contextOf(given: string): unknown {
  try {
    return JSON.parse(given);
  } catch {
    return fail('--context is JSON, such as \'{"userName": "Ada"}\'.');
  }
}

/** A shell with one variable, `app`. */
const shell = (app: unknown): void => {
  process.stdout.write(`${scenes.map(each => each.address).join(', ')}\n`);
  const repl = start({ prompt: `${door}> ` });
  repl.context.app = app;
  // Tab completes as Node's own shell does, without what every object has: `app.` offers `read` and `act`, not `valueOf`.
  type Done = (error: Error | null, result: [string[], string]) => void;
  const shown = repl as unknown as { completer: (line: string, done: Done) => void };
  const complete = shown.completer;
  // Node's completer takes `await app.inc` for one word; what follows the last `await` is completed instead.
  shown.completer = (line, done) => complete.call(repl, line.replace(/^[^]*\bawait\s+/, ''), (error, [found, part]) =>
    done(error, [ownOnly(found), part]));
};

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

if (door === 'calls') shell(toCalls(scenes));
else if (door === 'live') shell(toLive(scenes));
else if (door === 'mcp') {
  const binding = toMCP(scenes, { name: 'libretto-preview', version: '0' });
  const context = contextOf(values.context);
  await serveStdio((message, peer) => binding.handle(context, message, peer));
} else if (door === 'http') {
  const context = contextOf(values.context);
  const endpoints = toHTTP(scenes);
  const server = createServer(async (req, res) => {
    const route = `${req.method} ${(req.url ?? '/').split('?')[0]}`;
    const endpoint = endpoints[route];
    if (endpoint === undefined) return res.writeHead(404).end();
    const body = (await Array.fromAsync(req.setEncoding('utf8'))).join('');
    const [status, headers, said] = await endpoint(context, { body, headers: req.headers });
    res.writeHead(status, headers).end(said);
  });
  const socket = values.host.includes('/');
  if (socket) server.listen(values.host);
  else server.listen(Number(values.port), values.host);
  server.on('listening', () => {
    const where = socket ? values.host : `http://${values.host}:${values.port}`;
    process.stderr.write(`${scenes.map(each => each.address).join(', ')} on ${where}\n`);
  });
} else fail(`There is no door called ${door}: calls, live, http and mcp are.`);
