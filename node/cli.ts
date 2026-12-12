#!/usr/bin/env node
/**
 * The `libretto` command: reach an app, as `libretto(target)` does, then engage it (objects, the protocol
 * or messages, on this terminal) or serve it on, at one or more targets. `libretto help` says how; HELP below is it.
 *
 * A local app is a module whose default export is its list of scenes. It is given the types its code says
 * (generator.ts), and with `--watch` it is loaded again when its files change, its state starting again.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, watch, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { registerHooks } from 'node:module';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { start, type REPLServer } from 'node:repl';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isTemplate, type AddressParams } from '../src/addresses.ts';
import { listenPlace, transportOf, type Transport } from './target.ts';
import { engageRest } from './rest-shell.ts';
import { inspectMcp } from './inspector.ts';
import { unreadableOf, type MessageBinding } from '../src/bindings.ts';
import type { Peer } from '../src/mcp.ts';
import type { HTTPHandler, HTTPRequest } from '../src/resources.ts';
import { Scene } from '../src/scenes.ts';
import type { Json } from '../src/types.ts';
import { typesOf } from './generator.ts';
import { html, htmlPresenter, http, libretto, mcp, mcpPage, messages, rest, stdio, type HTMLScene, type Libretto } from './index.ts';
import { httpServerOf, LIMIT } from './http-server.ts';
import { serveStdio } from './stdio.ts';
import { formatJson } from './terminal-format.ts';
import type { CollapseMode } from '../terminal/index.ts';
import { cliPresenter, tuiPresenter } from '../terminal/index.ts';
import { runTui } from './tui.ts';
import { runTerminal } from './terminal.ts';

const HELP = `libretto: reach a Libretto app, then engage it or serve it.

  libretto <target> [engage [<mode>]] [options]
  libretto <target> serve <transport> [binding] ... [options]
  libretto types <module> [--out <file>] [--check]
  libretto help

Targets
  A target is an app module or a transport followed by an
  optional binding. The default binding is messages.

  An app module is a collection of scenes, its default
  export. It runs in this process.

  A binding is how the app's requests are written:
    messages   JSON messages, one request each
    rest       HTTP: each scene a resource, each action one
               under it
    html       pages with links and native action forms
    spa        a browser-rendered page with messages
    mcp        the Model Context Protocol, for a model's host
  Objects, protocol and terminal use a messages endpoint.

  A transport carries what a binding writes:
    8791 or host[:port][/path]   HTTP (bare port: loopback)
    http://host:port/path     HTTP, at that URL
    http+unix://%2Fa.sock/p   HTTP on the Unix socket /a.sock
    stdio://cmd args/         a program's input and output:
                              the first word that ends in /
                              ends the command, and loses it
    stdio, stdio:// or -      serve on this process's stdio

Engage
  objects            each scene an object: its state values,
                     its actions and links functions
  protocol           the requests as calls: read, act, check,
                     watch
  messages           the requests as JSON, one per line
  tui                keyboard interface (interactive default)
                     t / T cycle panes, Esc keeps the draft
                     Ctrl+T / Ctrl+R cycle panes while editing
                     1–9 select panes (Ctrl+digit where forwarded)
  cli                slash commands (default for pipes)
                     :t lists conversations, :back leaves one
  terminal           alias for cli
  rest               HTTP shell and local Swagger UI for a module
                     or a REST mount (HTTP or Unix socket)
  spa                opens a browser-rendered page locally
  html               opens a local HTML server for an app or
                     opens an existing HTML URL
  mcp                opens MCP Inspector for a local module,
                     HTTP endpoint or stdio program. The first
                     launch downloads Inspector through npm.

Serve
  Serves the app at every target given, until stopped.
  Targets on one port or socket share it. A failure is
  answered 500 with no word of it, and told to stderr.

Options
  --context k=v&k=v flat string fields (quote in a shell)
  --context <json>  what every call is made as: {} if not given
  --context <file>  a module whose default export is that, or
                    a function of each HTTP request making it,
                    which may throw refuse(401, 'Sign in.')
  --header <h: v>   a header every HTTP call carries
  --limit <bytes>   the most a request's body holds: 1048576
  --swagger         serve Swagger UI beside rest
  --scenes <file>   HTML pages of whole scenes, keyed by scene
                    name: the module's default export
  --collapsed [all|groups|lists]
                    start the TUI with those headings folded
  --watch           reload an app module when its files change
  --name <name>     what mcp calls itself: its folder's name
  --version <v>     and its version: 0
  --page <file>     a browser module calling mountMcpApp: mcp
                    bundles it with esbuild into the page of
                    an MCP App, and offers the tool show

Examples
  libretto examples/counter/app.ts --context userName=Reader
  libretto examples/counter/app.ts engage mcp
  libretto examples/shop/app.ts engage mcp \\
      --page examples/clients/mcp-app.js
  libretto 127.0.0.1:8790/mcp engage mcp
  libretto examples/counter/app.ts serve \\
      8790 rest \\
      127.0.0.1:8790/mcp mcp
  libretto stdio://ssh box libretto app.js \\
      serve stdio:/// engage messages

Every binding and transport
               http://, http+unix://   stdio://
  messages     reach, serve            reach, serve
  rest         serve                   -
  html         serve                   -
  spa          serve                   -
  mcp          serve                   serve

  reach: the first target; serve: a target after serve.
  On stdio, reach names the command of a program that
  serves; serve names none, as this program is started.
  Any HTTP or MCP client reaches what is served.
`;

function fail(sentence: string): never {
  process.stderr.write(`${sentence}\nlibretto help says how the command is used.\n`);
  process.exit(2);
}
const sentenceOf = (error: unknown): string => error instanceof Error ? error.message : String(error);

const words = process.argv.slice(2);

if (words.length === 0 || ['help', '--help', '-h'].includes(words[0] as string)) {
  process.stdout.write(HELP);
  process.exit(0);
}

// `libretto types <module>`: what the app's code says of its scenes' types, as JSON, for `libretto(scenes, { types })`.
// With `--check`, nothing is written: it fails where the file is not what the code says now.
if (words[0] === 'types') {
  const { positionals, values } = parseArgs({ args: words.slice(1), allowPositionals: true, options: { out: { type: 'string' }, check: { type: 'boolean', default: false } } });
  const app = positionals[0];
  if (app === undefined) fail('Say which app module.');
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

// ---- Reading the words ---------------------------------------------------------------------------------------------

const BINDINGS = ['messages', 'rest', 'mcp', 'html', 'spa'] as const;
type BindingName = typeof BINDINGS[number];
type Target = { readonly kind: 'module'; readonly path: string } | { readonly kind: 'binding'; readonly binding: BindingName; readonly transport: Transport };

const options = { collapsed: undefined as CollapseMode | undefined, scenes: undefined as string | undefined, context: undefined as string | undefined, headers: [] as string[], watch: false, name: undefined as string | undefined, version: undefined as string | undefined, limit: undefined as string | undefined, swagger: false, page: undefined as string | undefined };
let at = 0;

/** The next word that is not an option, the options before it taken. A stdio command's words are read raw instead. */
function take(): string | undefined {
  while (at < words.length && (words[at] as string).startsWith('--')) {
    const option = words[at++] as string;
    const value = (): string => at < words.length ? words[at++] as string : fail(`${option} is given a value.`);
    if (option === '--context') options.context = value();
    else if (option === '--scenes') options.scenes = value();
    else if (option === '--header') options.headers.push(value());
    else if (option === '--collapsed' || option.startsWith('--collapsed=')) {
      const next = words[at];
      const kind = option !== '--collapsed' ? option.slice('--collapsed='.length)
        : next && ['all', 'group', 'groups', 'list', 'lists'].includes(next) ? words[at++] : 'all';
      if (kind === 'group' || kind === 'groups') options.collapsed = 'groups';
      else if (kind === 'list' || kind === 'lists') options.collapsed = 'lists';
      else if (kind === 'all') options.collapsed = 'all';
      else fail('--collapsed accepts all, groups or lists.');
    } else if (option === '--watch') options.watch = true;
    else if (option === '--name') options.name = value();
    else if (option === '--version') options.version = value();
    else if (option === '--limit') options.limit = value();
    else if (option === '--swagger') options.swagger = true;
    else if (option === '--page') options.page = value();
    else fail(`There is no option ${option}.`);
  }
  return words[at++];
}

/** Command arguments stay separate, including spaces within a quoted argument. */
function cliTransport(word: string, serve: boolean): Transport {
  if (serve && word === '-') return transportOf('stdio');
  if (!word.startsWith('stdio://') || word === 'stdio://') return transportOf(word);
  const command: string[] = [];
  let arg: string | undefined = word.slice('stdio://'.length);
  while (arg !== undefined) {
    if (arg.endsWith('/')) {
      command.push(arg.slice(0, -1));
      return { kind: 'stdio', command };
    }
    command.push(arg);
    arg = words[at++];
  }
  return fail('End a stdio command with /.');
}

function targetOf(word: string | undefined, serve = false): Target {
  if (!word) return fail('Give an app module or a transport target.');
  if (!serve && !word.includes('://') && (/^(?:\.{1,2}\/|\/)/.test(word) || /\.[cm]?[jt]s$/.test(word))) {
    if (!existsSync(word)) return fail(`App module not found: ${word}.`);
    return { kind: 'module', path: resolve(word) };
  }
  try {
    const transport = cliTransport(word, serve);
    const next = words[at] as BindingName;
    const binding = BINDINGS.includes(next) ? next : 'messages';
    if (binding === next) at++;
    return { kind: 'binding', binding, transport };
  } catch (error) {
    return fail(sentenceOf(error));
  }
}

const where = (target: Target): string => target.kind === 'module' ? relative(process.cwd(), target.path) : target.transport.kind === 'stdio' ? `stdio://${target.transport.command.join(' ')}` : target.transport.url;

const reached = targetOf(take());
const action = take();
let mode: 'rest' | 'objects' | 'protocol' | 'messages' | 'terminal' | 'tui' | 'cli' | undefined;
const served: Target[] = [];
let previewHTML = false;
let previewSPA = false;

/** Use the desktop URL handler and keep the printed URL available on headless machines. */
async function openHTML(url: string): Promise<boolean> {
  process.stderr.write('Open in browser: ' + url + '\n');
  const windows = process.platform === 'win32';
  const opener = windows ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = windows ? ['url.dll,FileProtocolHandler', url] : [url];
  try {
    const child = spawn(opener, args, { stdio: 'ignore', detached: true });
    const [code] = await once(child, 'close');
    if (code === 0) return true;
  } catch (error) {
    process.stderr.write(opener + ': ' + sentenceOf(error) + '\n');
  }
  process.stderr.write('Could not open the browser automatically. Use the URL above.\n');
  return false;
}

function inspectorArgs(target: Target): string[] {
  if (options.limit || options.swagger) return fail('--limit and --swagger apply when serving HTTP.');
  if (target.kind === 'module') {
    if (options.headers.length) return fail('--header applies to an HTTP target.');
    const command = [process.execPath, fileURLToPath(import.meta.url), target.path, 'serve', '-', 'mcp'];
    for (const key of ['context', 'name', 'version', 'page'] as const) {
      if (options[key] !== undefined) command.push('--' + key, key === 'page' ? resolve(options[key]) : options[key]);
    }
    if (options.watch) command.push('--watch');
    return ['--', ...command];
  }
  if (target.binding === 'rest' || target.binding === 'html') return fail('Give Inspector the URL of an MCP endpoint.');
  if (options.context !== undefined || options.watch || options.name !== undefined || options.version !== undefined || options.page !== undefined) {
    return fail('Set the context, name, version, page and watch options on the app module being served.');
  }
  const transport = target.transport;
  if (transport.kind === 'http') {
    return ['--server-url', transport.url, '--transport', 'http', ...options.headers.flatMap(header => ['--header', header])];
  }
  if (transport.kind === 'stdio' && transport.command.length) {
    if (options.headers.length) return fail('--header applies to an HTTP target.');
    return ['--', ...transport.command];
  }
  return fail('Inspector takes an app module, an HTTP URL, or a stdio command.');
}

if (action === undefined || action === 'engage') {
  const terminalMode = process.stdin.isTTY && process.stdout.isTTY ? 'tui' : 'cli';
  const defaultMode = reached.kind === 'binding' && reached.binding !== 'messages' ? reached.binding : terminalMode;
  const given = (action === 'engage' ? take() : undefined) ?? defaultMode;
  if (take() !== undefined) fail('engage takes one mode.');
  if (options.collapsed && given !== 'tui') fail('--collapsed applies to the TUI.');
  if (given === 'html') {
    if (options.headers.length) fail('A browser supplies its own request headers.');
    if (options.name !== undefined || options.version !== undefined || options.swagger) fail('HTML takes its own presenter and context options.');
    if (reached.kind === 'binding' && reached.transport.kind !== 'stdio') {
      if (reached.transport.kind !== 'http' || reached.binding === 'rest' || reached.binding === 'mcp') {
        fail('Give the browser an app module or an HTTP(S) HTML endpoint.');
      }
      if (options.context !== undefined || options.scenes !== undefined || options.watch || options.limit !== undefined) {
        fail('Set server options when launching the app module.');
      }
      process.exit(await openHTML(reached.transport.url) ? 0 : 1);
    }
    served.push({ kind: 'binding', binding: 'html', transport: transportOf(0) });
    previewHTML = true;
  } else if (given === 'spa') {
    if (options.headers.length || options.name !== undefined || options.version !== undefined || options.swagger || options.scenes !== undefined) fail('SPA takes its own context options.');
    served.push({ kind: 'binding', binding: 'spa', transport: transportOf(0) });
    previewSPA = true;
  } else {
    if (options.scenes !== undefined) fail('--scenes applies when serving HTML.');
    if (given === 'mcp') process.exit(await inspectMcp(inspectorArgs(reached)).catch(error => fail(sentenceOf(error))));
    if (!['rest', 'objects', 'protocol', 'messages', 'terminal', 'cli', 'tui'].includes(given)) fail(`Unknown engage mode: ${given}.`);
    if (given === 'tui' && terminalMode !== 'tui') fail('The TUI needs an interactive terminal. Use engage cli for piped input.');
    mode = given as typeof mode;
  }
} else if (action === 'serve') {
  for (let word = take(); word !== undefined; word = take()) served.push(targetOf(word, true));
  if (options.collapsed) fail('--collapsed applies to the TUI.');
  if (served.length === 0) fail('Give serve a transport, optionally followed by its binding.');
} else fail(`${action} is no action: engage and serve are.`);

if (reached.kind === 'binding') {
  if (mode === 'rest' && (reached.binding === 'mcp' || reached.binding === 'html' || reached.transport.kind === 'stdio')) fail('Give the REST shell an HTTP mount or an app module.');
  if (mode !== 'rest' && reached.binding !== 'messages') fail(`Only messages can reach an app: ${reached.binding} serves one.`);
  if (reached.transport.kind === 'stdio' && reached.transport.command.length === 0) fail('stdio:// alone is this process\'s own: reach an app a program serves as stdio://node server.js/.');
  if (options.watch) fail('--watch reloads an app module, and this app is not one.');
}
for (const each of served) {
  if (each.kind === 'module') fail(`${where(each)} is an app module: an app is served at a binding and a transport.`);
  if (each.kind !== 'binding') continue;
  if (each.transport.kind === 'stdio' && each.transport.command.length > 0) fail(`An app is served on stdio:// alone, this process's own: not on ${where(each)}.`);
  if ((each.binding === 'rest' || each.binding === 'html' || each.binding === 'spa') && each.transport.kind === 'stdio') fail(each.binding + ' needs HTTP.');
}
if (served.filter(each => each.kind === 'binding' && each.transport.kind === 'stdio').length > 1) fail('This process has one input and output, so one target on stdio://.');

let scenes: Record<string, HTMLScene> | undefined;
if (options.scenes !== undefined) {
  if (!served.some(target => target.kind === 'binding' && target.binding === 'html')) fail('--scenes applies when serving HTML.');
  const module = await import(pathToFileURL(resolve(options.scenes)).href).catch(error => fail(sentenceOf(error)));
  const mapping: unknown = module.default;
  if (mapping === null || typeof mapping !== 'object' || Array.isArray(mapping) || Object.values(mapping).some(value => typeof value !== 'function')) {
    fail('Export an object of functions that draw whole scenes, keyed by scene name, as the default.');
  }
  scenes = mapping as Record<string, HTMLScene>;
}

// The context: JSON, or a module whose default export is the context, or a function that makes it from each HTTP
// request. Elsewhere (engaging, stdio) such a function is called once, with no request.
let contextOf: (request?: HTTPRequest) => unknown = () => ({});
if (options.context !== undefined) {
  const given = options.context;
  let json: { value: unknown } | undefined;
  try {
    json = { value: JSON.parse(given) };
  } catch {
    json = undefined;
  }
  if (json !== undefined) contextOf = () => (json as { value: unknown }).value;
  else if (given.includes('=') && !existsSync(given)) {
    const fields = Object.fromEntries(new URLSearchParams(given));
    if (Object.hasOwn(fields, '') || given.split('&').some(pair => !pair.includes('='))) fail('Give context as key=value pairs.');
    contextOf = () => fields;
  } else if (existsSync(given)) {
    const made = (await import(pathToFileURL(resolve(given)).href).catch(error => fail(`${given} could not be loaded: ${sentenceOf(error)}`)) as { default?: unknown }).default;
    if (made === undefined) fail(`${given} has no default export: the context, or a function of the request that makes it.`);
    contextOf = typeof made === 'function' ? made as (request?: HTTPRequest) => unknown : () => made;
  } else fail(`--context takes key=value pairs, JSON or a context module.`);
}
// One context for what has no request: engaging, and serving on stdio.
const context: unknown = (mode !== undefined && mode !== 'rest') || served.some(each => each.kind === 'binding' && each.transport.kind === 'stdio')
  ? await Promise.resolve().then(() => contextOf()).catch(error => fail(`The context could not be made with no request: ${sentenceOf(error)}`))
  : undefined;
const limit = options.limit === undefined ? LIMIT : Number(options.limit);
if (!Number.isInteger(limit) || limit <= 0) fail(`--limit is a number of bytes: not ${options.limit}.`);
if (options.swagger && mode !== 'rest' && !served.some(each => each.kind === 'binding' && each.binding === 'rest')) fail('--swagger serves Swagger UI beside rest, and none is served.');
if (options.page !== undefined && !served.some(each => each.kind === 'binding' && each.binding === 'mcp')) fail('--page is the page of an MCP App, and no mcp is served.');
const headers: { [name: string]: string } = {};
for (const each of options.headers) {
  const colon = each.indexOf(':');
  if (colon <= 0) fail(`--header is a name and a value, such as 'authorization: Ada': not ${each}.`);
  headers[each.slice(0, colon).trim().toLowerCase()] = each.slice(colon + 1).trim();
}

if (mode === 'rest' && reached.kind === 'binding' && reached.transport.kind !== 'stdio') {
  if (options.context !== undefined) fail('Set the context when serving the app, or use --header to reach it.');
  await engageRest(reached.transport, headers, limit).catch(error => fail(sentenceOf(error)));
  process.exit(0);
}

// ---- The app --------------------------------------------------------------------------------------------------------

// Loading a module again: each time, the app's own files are imported anew, under a version of their address that is
// new; the library and what is under node_modules are not, so a scene is still the library's own `Scene`.
const folder = reached.kind === 'module' ? dirname(reached.path) : process.cwd();
let generation = 0;
const loaded = new Set<string>();
const library = ['src', 'node'].map(each => fileURLToPath(new URL(`../${each}/`, import.meta.url)));
const own = (file: string): boolean =>
  file.startsWith(folder + sep) && !file.includes(`${sep}node_modules${sep}`) && !library.some(each => file.startsWith(each));
if (reached.kind === 'module') {
  registerHooks({
    resolve(specifier, hookContext, next) {
      const found = next(specifier, hookContext);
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
}

/** The app: the module as its files say now, with the types its code gives, or the one the target reaches. */
async function load(): Promise<Libretto<unknown>> {
  if (reached.kind === 'binding') {
    const { transport } = reached;
    if (transport.kind === 'stdio') return await libretto(stdio(transport.command)) as Libretto<unknown>;
    return await libretto<unknown>(transport.url, { headers });
  }
  const module = await import(pathToFileURL(reached.path).href) as { readonly default?: unknown };
  const scenes = module.default;
  if (!Array.isArray(scenes) || scenes.length === 0 || !scenes.every(each => each instanceof Scene)) {
    throw new Error(`${where(reached)} has no list of scenes as its default export, such as \`export default [homeScene]\`.`);
  }
  return await libretto(scenes as Scene[], { types: typesOf(reached.path) });
}

let app: Libretto<unknown> = await load().catch(error => fail(sentenceOf(error)));

/** What changes with the app when it is loaded again: each part's own. */
const swaps: Array<() => void> = [];
let repl: REPLServer | undefined;
let prompted: ReturnType<typeof createInterface> | undefined;
/** How many typed messages wait for their answers: what comes meanwhile is printed without a prompt after it. */
let answering = 0;

/** A line for the person: above the prompt where there is one, else on the error stream. */
const say = (text: string): void => {
  if (repl !== undefined) {
    repl.output.write(`\n${text}\n`);
    repl.displayPrompt(true);
  } else if (prompted !== undefined) {
    if (answering > 0) return void process.stdout.write(`${text}\n`);
    process.stdout.write(`\n${text}\n`);
    prompted.prompt(true);
  } else process.stderr.write(`${text}\n`);
};

if (options.watch) {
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
        say(`${files} changed, and the app could not be loaded: ${sentenceOf(error)}. The app before goes on.`);
      }
    }, 150);
  });
}

/** The scenes, one to a line, by name and address. */
const sceneLines = (): string => {
  const width = Math.max(...app.scenes.map(each => each.name.length));
  return app.scenes.map(each => `  ${each.name.padEnd(width)}  ${each.address}`).join('\n');
};
const first = () => app.scenes.length === 0
  ? { name: 'home', address: '/' }
  : app.scenes.find(each => !isTemplate(each.address));
const interactive = process.stdin.isTTY === true;

/** Ends the app, a program it started included, and this process. */
const end = async (code = 0): Promise<never> => {
  await app.close().catch(() => {});
  process.exit(code);
};

// ---- Engage ---------------------------------------------------------------------------------------------------------

/** The app as objects, each scene opened with the context already said. */
function objectsOf(): unknown {
  const objects = app.toObjects();
  const bound: { [name: string]: (params?: AddressParams) => Promise<unknown> } = {};
  for (const { name } of app.scenes) bound[name] = params => objects[name]!(context, params);
  Object.defineProperty(bound, '$open', { value: (address: string) => objects.$open(address, context) });
  return bound;
}

/** The app's protocol, each request made with the context already said. */
function protocolOf(): unknown {
  return {
    read: (request: never) => app.read(context, request),
    act: (request: never) => app.act(context, request),
    check: (request: never) => app.check(context, request),
    watch: (request: never, watcher: never) => app.watch(context, request, watcher),
    changed: () => app.changed(),
    scenes: app.scenes,
    shape: () => app.shape(),
  };
}

/** A shell with one variable, `app`, which is the app as it is now. */
function shell(prompt: string, variable: () => unknown): void {
  repl = start({ prompt });
  repl.context.app = variable();
  swaps.push(() => { (repl as REPLServer).context.app = variable(); });
  repl.on('exit', () => { void end(); });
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

const shown = (message: Json): string => formatJson(JSON.stringify(message));

/** Messages on this terminal: a prompt, each answer printed, and what a watch tells printed as it comes. */
async function engageMessages(): Promise<void> {
  const binding = messages();
  let handle = app.handler(binding);
  swaps.push(() => { handle = app.handler(binding); });
  if (!interactive) {
    // Piped: nothing but the answers is written.
    await serveStdio((message, peer) => handle(context, message, peer), { unreadable: unreadableOf(binding) }).closed;
    return end();
  }
  const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: 'm> ' });
  prompted = lines;
  let closed = (): void => {};
  const ended = new Promise<void>(resolve => { closed = resolve; });
  const peer: Peer = {
    send: message => say(shown(message)),
    ending: ended,
    closed: ended,
    request: async () => { throw new Error('Nothing is asked of this terminal.'); },
    capabilities: undefined,
  };
  lines.on('line', line => {
    void (async () => {
      if (line.trim() !== '') {
        let message: Json;
        try {
          message = JSON.parse(line) as Json;
        } catch {
          process.stdout.write(`${shown(unreadableOf(binding)())}\n`);
          return lines.prompt();
        }
        answering++;
        try {
          const answer = await handle(context, message, peer);
          if (answer !== undefined) process.stdout.write(`${shown(answer)}\n`);
        } catch (error) {
          process.stdout.write(`${shown({ error: sentenceOf(error) })}\n`);
        } finally {
          answering--;
        }
      }
      lines.prompt();
    })();
  });
  lines.on('close', () => { closed(); void end(); });
  lines.prompt();
}

if (mode === 'rest') {
  let handle = app.handler(rest());
  swaps.push(() => { handle = app.handler(rest()); });
  try { await engageRest(async (_, req) => handle(await contextOf(req), req), headers, limit); }
  finally { await app.close(); }
  process.exit(0);
} else if (mode === 'cli' || mode === 'terminal' || mode === 'tui') {
  // Forward each call to the current app when --watch reloads a module.
  const sessionApp: Pick<Libretto<unknown>, 'watch' | 'act' | 'read'> = {
    watch: (...args) => app.watch(...args), act: (...args) => app.act(...args), read: (...args) => app.read(...args),
  };
  if (mode === 'tui') {
    await runTui(sessionApp, context, first()?.address, tuiPresenter, reload => swaps.push(reload), options.collapsed).catch(error => fail(sentenceOf(error)));
  } else await runTerminal(sessionApp, context, first()?.address, { presenter: cliPresenter });
  await end();
} else if (mode !== undefined) {
  const target = where(reached);
  if (interactive) {
    const entry = first();
    const greeting = {
      objects: `Objects of ${target}.\n\`app\` opens each scene, such as s = await app.${entry === undefined ? '$open(address)' : `${entry.name}()`}.\nA scene's state is values; its actions and links, functions.`,
      protocol: `The protocol of ${target}.\n\`app\` reads, acts, checks and watches, such as\nawait app.read(${entry === undefined ? '{address}' : `{address: '${entry.address}'}`}).`,
      messages: `Messages of ${target}, one JSON object a line.\n${entry === undefined ? 'Give a concrete address in each read.' : `To read ${entry.name}: {"id": 1, "read": {"address": "${entry.address}"}}`}`,
    }[mode];
    process.stdout.write(`${greeting}\nIts scenes:\n${sceneLines()}\n${options.watch ? 'Watching its files.\n' : ''}\n`);
  }
  if (mode === 'objects') shell('o> ', objectsOf);
  else if (mode === 'protocol') shell('p> ', protocolOf);
  else await engageMessages();
}

// ---- Serve ----------------------------------------------------------------------------------------------------------

/** What mcp says it is. */
const mcpOptions = {
  name: options.name ?? (reached.kind === 'module' ? basename(folder) : 'libretto'), version: options.version ?? '0',
  ...(options.page === undefined ? {} : { page: await mcpPage(options.page).catch(error => fail(sentenceOf(error))) }),
};

/** A binding by its name. */
const bindingOf = (name: Exclude<BindingName, 'spa'>) => name === 'html' ? html({ presenter: htmlPresenter, ...(scenes === undefined ? {} : { scenes }) }) : name === 'rest' ? rest({ swagger: options.swagger }) : name === 'mcp' ? mcp(mcpOptions) : messages();

/** An HTTP URL's place and path: where it listens, and under which path. */
function placeOf(transport: Exclude<Transport, { kind: 'stdio' }>) {
  const place = listenPlace(transport);
  if ('socket' in place) {
    const origin = 'http+unix://' + encodeURIComponent(place.socket);
    return { origin, path: place.path, listen: (server: Server) => server.listen(place.socket) };
  }
  const origin = new URL(transport.url).origin;
  return { origin, path: place.path, listen: (server: Server) => server.listen(place.port, place.host) };
}

if (served.length > 0) {
  // Everything for a person goes to the error stream: the output may be the binding's.
  const told: string[] = [];
  const groups = new Map<string, { place: ReturnType<typeof placeOf>; targets: Array<{ binding: BindingName; path: string }> }>();
  // Stopped, the servers close, and a socket's file goes with its server.
  const servers: Server[] = [];
  const spaPage = served.some(each => each.kind === 'binding' && each.binding === 'spa')
    ? await mcpPage(fileURLToPath(new URL('../web/spa-client.js', import.meta.url))) : undefined;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      for (const server of servers) { server.close(); server.closeAllConnections(); }
      void end();
    });
  }
  for (const each of served) {
    if (each.kind !== 'binding' || each.transport.kind === 'stdio') continue;
    try {
      const place = placeOf(each.transport);
      const group = groups.get(place.origin) ?? { place, targets: [] };
      group.targets.push({ binding: each.binding, path: place.path });
      groups.set(place.origin, group);
    } catch (error) { fail(sentenceOf(error)); }
  }
  for (const { place, targets } of groups.values()) {
    // The longest path is asked first: MCP's, under the scenes', is not taken for an action.
    targets.sort((one, other) => other.path.length - one.path.length);
    const handlersOf = (): HTTPHandler<unknown>[] => targets.map(each => {
      if (each.binding !== 'spa') return app.handler(bindingOf(each.binding) as never, http({ path: each.path })) as HTTPHandler<unknown>;
      const messagesPath = each.path + '/.libretto/messages';
      const handle = app.handler(messages(), http({ path: messagesPath })) as HTTPHandler<unknown>;
      return async (context, request) => {
        const path = request.path.split('?')[0];
        if (path === each.path || path === (each.path || '') + '/') {
          if (request.method !== 'GET') return [405, { allow: 'GET' }, ''];
          return [200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, spaPage!];
        }
        if (path !== messagesPath) return undefined;
        const origin = request.headers?.origin;
        if (typeof origin !== 'string' || origin !== 'http://' + request.headers?.host) return [403, {}, ''];
        return handle(context, request);
      };
    });
    let handlers = handlersOf();
    swaps.push(() => { handlers = handlersOf(); });
    const server = httpServerOf(() => handlers, contextOf, limit);
    await new Promise<void>((done, failed) => {
      server.once('error', failed).once('listening', () => done());
      place.listen(server);
    }).catch(error => fail(`${place.origin} cannot be served: ${sentenceOf(error)}`));
    servers.push(server);
    const listening = server.address();
    const origin = listening && typeof listening !== 'string'
      ? place.origin.replace(/:\d+$/, ':' + listening.port) : place.origin;
    if (previewSPA) void openHTML(origin + '/');
    if (previewHTML) {
      const entry = first();
      if (entry) void openHTML(origin + entry.address);
      else if (app.scenes.length === 0) void openHTML(origin + '/');
      else process.stderr.write('Open a concrete scene address under ' + origin + '. Scenes:\n' + sceneLines() + '\n');
    }
    for (const each of targets) {
      told.push(`${each.binding.padEnd(9)} ${origin}${each.path === '' ? '/' : each.path}`);
      if (each.binding === 'rest' && options.swagger) told.push(`          Swagger UI: ${origin}${each.path}/.libretto/api`);
    }
  }
  const onStdio = served.find(each => each.kind === 'binding' && each.transport.kind === 'stdio') as { binding: BindingName } | undefined;
  if (onStdio !== undefined) told.push(`${onStdio.binding.padEnd(9)} stdio://`);
  process.stderr.write(`Serving ${where(reached)}${served.some(each => each.kind === 'binding' && each.binding === 'mcp') ? ` (mcp as ${mcpOptions.name} ${mcpOptions.version})` : ''}:\n${told.map(line => `  ${line}`).join('\n')}\n${options.watch ? 'Watching its files.\n' : ''}`);
  if (onStdio !== undefined) {
    const binding = bindingOf(onStdio.binding as Exclude<BindingName, 'spa'>) as MessageBinding<unknown>;
    let handle = app.handler(binding);
    swaps.push(() => { handle = app.handler(binding); });
    await serveStdio((message, peer) => handle(context, message, peer), { unreadable: unreadableOf(binding) }).closed;
    // With nothing served over HTTP, the input's end is the end.
    if (groups.size === 0) await end();
  }
}
