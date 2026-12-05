#!/usr/bin/env node
/**
 * The `libretto` command. `libretto preview <door> <app>` opens an app for a developer: an app is a module whose
 * default export is its list of scenes. The preview reads the types the app's code gives (generator.ts), TypeScript's or
 * those of its defaults, for the scenes' contexts and their actions' inputs.
 *
 * `libretto types <app> --out <file>` writes those types as JSON, for an app's own server to give `libretto(scenes,
 * { types })`; `--check` fails where the file is no longer what the code says.
 *
 *     libretto preview protocol app.js             a shell where `app` is libretto(scenes)
 *     libretto preview objects app.js              a shell where `app` is libretto(scenes).toObjects()
 *     libretto preview http app.js [--host] [--port]   libretto(scenes).toHTTPServer(...)
 *     libretto preview mcp app.js                  libretto(scenes).toMCPServer(...), on this process's input and output
 *
 * Over HTTP and MCP every request is made with the context given by `--context`, as JSON; `{}` where it is not given.
 * A host with a `/` in it is a Unix domain socket's path, and the port is then not used. Over HTTP, Swagger UI is at
 * `/.libretto/api`.
 */
import { start } from 'node:repl';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Scene } from '../src/scenes.ts';
import { libretto } from './index.ts';
import { typesOf } from './generator.ts';

const USAGE = `Usage:
  libretto types <app> [--out <file>] [--check]
  libretto preview protocol <app>
  libretto preview objects <app>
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
    out: { type: 'string' },
    check: { type: 'boolean', default: false },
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

const module = await import(pathToFileURL(resolve(path as string)).href) as { readonly default?: unknown };
const scenes = module.default;
if (!Array.isArray(scenes) || scenes.length === 0 || !scenes.every(each => each instanceof Scene)) {
  fail(`${path} has no list of scenes as its default export, such as \`export default [homeScene]\`.`);
}
// What the code says of its types (generator.ts): a scene's own schemas win over the generator's.
const app = libretto(scenes as Scene[], { types: typesOf(resolve(path as string)) });

/** The context every request is made with, from `--context`. */
function contextOf(given: string): unknown {
  try {
    return JSON.parse(given);
  } catch {
    return fail('--context is JSON, such as \'{"userName": "Ada"}\'.');
  }
}

/** A shell with one variable, `app`. */
const shell = (variable: unknown): void => {
  process.stdout.write(`${app.scenes.map(each => each.address).join(', ')}\n`);
  const repl = start({ prompt: `${door}> ` });
  repl.context.app = variable;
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

if (door === 'protocol') shell(app);
else if (door === 'objects') shell(app.toObjects());
else if (door === 'mcp') await app.toMCPServer({ name: 'libretto-preview', version: '0', context: contextOf(values.context) });
else if (door === 'http') {
  const context = contextOf(values.context);
  const socket = values.host.includes('/');
  await app.toHTTPServer({ context: () => context, swagger: true, ...(socket ? { socket: values.host } : { host: values.host, port: Number(values.port) }) });
  const where = socket ? values.host : `http://${values.host}:${values.port}`;
  process.stderr.write(`${app.scenes.map(each => each.address).join(', ')} on ${where}\nSwagger UI: ${where}/.libretto/api\n`);
} else fail(`There is no door called ${door}: protocol, objects, http and mcp are.`);
