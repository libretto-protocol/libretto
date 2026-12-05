/**
 * The showcase: one app, the example shop, running in this page, and every door to it, one tab at a time. A person uses it
 * through the browser face and through the shop's own presenter; a terminal is drawn in the page; a program calls its
 * plain web API, made from its map; a model calls it over the Model Context Protocol; an agent in the browser calls
 * it through WebMCP. Every door reads the same app, so what is done through one shows in all the others.
 *
 * Nothing here is a server: the library's server, its bindings and its faces are plain code, and run in the page.
 */
import { mcp, plain, serve, type ActAnswer, type After, type Json, type JsonGroup, type Seated, type Server } from '../src/index.ts';
import { SHOP_MAP, openShop, type Seat } from '../examples/shop/app.ts';
import '../examples/shop/presenters.ts';
import { h, mount } from '../web/face.ts';
import { show } from './highlight.ts';
import { presenters } from '../web/present.ts';
import { mountTerminal } from '../web/terminal.ts';
import { hostCall } from '../web/app-bridge.ts';

const ADDRESS = '/orders/42';
const after: After = (milliseconds, run) => {
  const timer = setTimeout(run, milliseconds);
  return () => clearTimeout(timer);
};
const shop = openShop(() => server.changed());
const server = serve(shop.app, { after, checked: true, map: SHOP_MAP });
setInterval(() => { shop.writeWord(); }, 330);

// Every act, whichever door it came through, is written in one log.
const log = document.getElementById('log') as HTMLElement;
function logged(door: string): Server<Seat> {
  return {
    read: (seat, request) => server.read(seat, request),
    check: (seat, request) => server.check(seat, request),
    act: async (seat, request) => {
      const answer: ActAnswer = await server.act(seat, request);
      const what = `${request.path.join('.')}${request.input !== undefined && Object.keys(request.input as JsonGroup).length > 0 ? ` ${JSON.stringify(request.input)}` : ''}`;
      const entry = h('li', { class: answer.taken ? 'taken' : 'refused' },
        h('span', { class: 'door' }, door),
        h('code', {}, what),
        h('span', { class: 'outcome' }, answer.taken ? 'taken' : answer.sentence));
      log.prepend(entry);
      return answer;
    },
  };
}
const seated = (door: string) => {
  const through = logged(door);
  return { read: (request: Parameters<Server<Seat>['read']>[1]) => through.read('reader', request), act: (request: Parameters<Server<Seat>['act']>[1]) => through.act('reader', request), check: (request: Parameters<Server<Seat>['check']>[1]) => through.check('reader', request) };
};

// A person: the face's own drawing, which also offers the scene to an agent in the browser, and the shop's presenter.
const face = mount(document.getElementById('face') as HTMLElement, { seated: seated('Face'), address: ADDRESS, agent: true });
mount(document.getElementById('presenter') as HTMLElement, { seated: seated('Presenter'), address: ADDRESS, presenters: presenters() });

// A person through the app's own React client (examples/react), built into one module with `pnpm build`.
{
  const root = document.getElementById('react') as HTMLElement;
  const bundle = '../examples/react/dist/door.js';
  import(/* @vite-ignore */ bundle).then((module: { mountShop: (element: HTMLElement, seated: Seated) => void }) => {
    document.head.append(h('link', { rel: 'stylesheet', href: '../examples/react/dist/door.css' }));
    module.mountShop(root, seated('React'));
  }).catch(() => {
    root.append(h('p', {}, 'The React client is not built yet. Run pnpm build:react, then reload.'));
  });
}

// A person at a terminal, drawn in the page.
mountTerminal(document.getElementById('terminal') as HTMLElement, seated('Terminal'), ADDRESS);

/** A request and its answer, as a program or a host would see them. */
function exchange(sent: string, received: string, good: boolean): HTMLElement {
  return h('div', { class: 'exchange' }, h('div', { class: 'label' }, 'Sent'), h('pre', {}, sent), h('div', { class: 'label' }, 'Received'), h('pre', { class: good ? 'good' : 'bad' }, received));
}

// A program: the plain web API from the map, and its OpenAPI document.
{
  const api = plain(logged('REST'), SHOP_MAP, { title: 'A small shop', version: '0.1.0' });
  const root = document.getElementById('api') as HTMLElement;
  const paths = api.openapi.paths as { [path: string]: { [verb: string]: { summary?: string; requestBody?: { content: { 'application/json': { schema: JsonGroup } } } } } };
  const operations = Object.entries(paths).flatMap(([path, verbs]) => Object.entries(verbs).map(([verb, operation]) => ({ path, verb: verb.toUpperCase(), operation })));
  const choose = h('select', { 'aria-label': 'An operation of the API' }, ...operations.map((each, index) => h('option', { value: String(index) }, `${each.verb} ${each.path}`))) as HTMLSelectElement;
  const target = h('input', { 'aria-label': 'Path', spellcheck: 'false' }) as HTMLInputElement;
  const body = h('textarea', { rows: '3', 'aria-label': 'Body', spellcheck: 'false' }) as HTMLTextAreaElement;
  const send = h('button', { type: 'button' }, 'Send');
  const out = h('div', {});
  const example = (schema: JsonGroup | undefined): string => {
    const properties = schema?.properties as { [name: string]: JsonGroup } | undefined;
    if (properties === undefined) return '';
    const sample: { [name: string]: Json } = {};
    for (const [name, property] of Object.entries(properties)) {
      const choices = property.oneOf as Array<{ const: Json }> | undefined;
      if (Array.isArray(choices)) sample[name] = choices[choices.length - 1]?.const ?? null;
      else if (property.type === 'integer' || property.type === 'number') sample[name] = 1;
      else if (property.type === 'string') sample[name] = name === 'line' ? 'Is it in stock?' : '';
    }
    return JSON.stringify(sample);
  };
  const pick = (): void => {
    const each = operations[Number(choose.value)];
    if (each === undefined) return;
    target.value = each.path.replace('{number}', '42').replace('{itemsId}', 'a1');
    body.value = each.verb === 'POST' ? example(each.operation.requestBody?.content['application/json'].schema) : '';
    body.disabled = each.verb !== 'POST';
  };
  choose.addEventListener('change', pick);
  send.addEventListener('click', async () => {
    const each = operations[Number(choose.value)];
    if (each === undefined) return;
    const request = { method: each.verb, target: target.value, headers: { 'content-type': 'application/json' }, ...(each.verb === 'POST' ? { body: body.value } : {}) };
    const response = await api.handle('reader', request);
    const headers = Object.entries(response.headers).filter(([name]) => name === 'location' || name === 'etag').map(([name, value]) => `\n${name}: ${value}`).join('');
    let shown = response.body;
    try { shown = JSON.stringify(JSON.parse(response.body), null, 2); } catch { /* an empty body is shown as it is */ }
    out.replaceChildren(exchange(`${request.method} ${request.target}${each.verb === 'POST' ? `\n\n${body.value}` : ''}`, `${response.status}${headers}${shown === '' ? '' : `\n\n${shown}`}`, response.status < 400));
  });
  const document_ = h('details', {}, h('summary', {}, 'The OpenAPI document'), h('pre', { class: 'document' }, JSON.stringify(api.openapi, null, 2)));
  root.append(h('div', { class: 'request' }, choose, target, body, send), out, document_);
  pick();
}

// A model: the Model Context Protocol, its messages as a host sends them.
{
  const binding = mcp(logged('MCP'), { name: 'libretto-shop', version: '0.1.0', map: SHOP_MAP });
  const root = document.getElementById('model') as HTMLElement;
  const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
  const choose = h('select', { 'aria-label': 'A tool' }, ...binding.tools.map(tool => h('option', { value: tool.name }, tool.name))) as HTMLSelectElement;
  const args = h('textarea', { rows: '3', 'aria-label': 'Arguments', spellcheck: 'false' }) as HTMLTextAreaElement;
  const call = h('button', { type: 'button' }, 'Call');
  const out = h('div', {});
  const samples: { [tool: string]: JsonGroup } = {
    read: { address: ADDRESS, part: ['order'] },
    act: { address: ADDRESS, path: ['add'], input: { name: 'Teapot' } },
    orders_add: { number: 42, name: 'Strainer' },
    orders_desk_say: { number: 42, line: 'When does it ship?' },
    orders_items_remove: { number: 42, _id: 'a1' },
  };
  const pick = (): void => { args.value = JSON.stringify(samples[choose.value] ?? { number: 42 }); };
  choose.value = 'orders_add';
  choose.addEventListener('change', pick);
  let id = 1;
  call.addEventListener('click', async () => {
    let parsed: Json;
    try { parsed = JSON.parse(args.value) as Json; } catch { out.replaceChildren(h('p', { class: 'refusal' }, 'The arguments are not JSON.')); return; }
    const message = { jsonrpc: '2.0', id: id++, method: 'tools/call', params: { _meta: meta, name: choose.value, arguments: parsed } };
    const answer = await binding.handle('reader', message as unknown as Json) as JsonGroup;
    const result = answer.result as JsonGroup | undefined;
    out.replaceChildren(exchange(JSON.stringify(message, null, 2), JSON.stringify(answer, null, 2), result !== undefined && result.isError !== true));
  });
  const listed = h('details', {}, h('summary', {}, `tools/list: ${binding.tools.length} tools`), h('pre', { class: 'document' }, JSON.stringify(binding.tools, null, 2)));
  root.append(h('div', { class: 'request' }, choose, args, call), out, listed);
  pick();
}

// A person in a model's conversation: the face as an MCP App, drawn as a chat host draws it, this page playing the host.
void (async () => {
  const root = document.getElementById('app-chat') as HTMLElement;
  const response = await fetch('face-app.html', { cache: 'no-cache' });
  if (!response.ok) {
    root.append(h('p', { class: 'muted' }, 'The page for the conversation is built by the site\'s server (node node/site.ts), which needs the library\'s development dependencies: run pnpm install.'));
    return;
  }
  const binding = mcp(logged('MCP App'), { name: 'libretto-shop', version: '0.1.0', face: await response.text() });
  let id = 1;
  const pass = async (method: string, params: unknown): Promise<{ result?: unknown; error?: unknown }> => {
    const answer = await binding.handle('reader', { jsonrpc: '2.0', id: id++, method, params: params as Json }) as JsonGroup;
    return answer.error === undefined ? { result: answer.result } : { error: answer.error };
  };
  // What the model asks for, and what it is answered: the scene, as it would be with "read".
  const input = { address: ADDRESS };
  const called = await pass('tools/call', { name: 'show', arguments: input });
  const page = ((await pass('resources/read', { uri: 'ui://libretto/face' })).result as { contents: Array<{ text: string }> }).contents[0]?.text ?? '';
  const frame = h('iframe', { title: 'The scene, drawn by the host' }) as HTMLIFrameElement;
  root.append(
    h('div', { class: 'bubble person' }, 'Show me my order, I want to change it.'),
    h('div', { class: 'bubble model' }, 'Here it is. You can add or remove items there, or ask the desk.', h('code', { class: 'tool-call' }, `show ${JSON.stringify(input)}`)),
    frame,
  );
  hostCall(frame, {
    html: page,
    input,
    result: called.result as { [name: string]: unknown },
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    pass,
    tallest: 760,
  });
})();

// An agent in the browser: WebMCP, where the browser has it, or a stand-in that follows the draft's rules.
{
  const root = document.getElementById('webmcp') as HTMLElement;
  type Tool = { name: string; description: string; execute: (input: JsonGroup) => Promise<unknown> };
  const has = (): boolean => 'modelContext' in document;
  const tools = new Map<string, Tool>();
  const list = h('ul', { class: 'tools' });
  const choose = h('select', { 'aria-label': 'A tool the page offers' }) as HTMLSelectElement;
  const args = h('textarea', { rows: '2', spellcheck: 'false', 'aria-label': 'Arguments' }) as HTMLTextAreaElement;
  const call = h('button', { type: 'button' }, 'Call');
  const out = h('div', {});
  const refreshList = (): void => {
    list.replaceChildren(...[...tools.values()].map(tool => h('li', {}, h('code', {}, tool.name), ` ${tool.description.split('. ')[0] ?? ''}`)));
    const chosen = choose.value;
    choose.replaceChildren(...[...tools.keys()].map(name => h('option', { value: name }, name)));
    if (tools.has(chosen)) choose.value = chosen;
  };
  const standIn = (): void => {
    (document as unknown as { modelContext: unknown }).modelContext = {
      registerTool(tool: Tool, options: { signal?: AbortSignal } = {}) {
        if (tools.has(tool.name)) return Promise.reject(new DOMException(`${tool.name} is there already.`, 'InvalidStateError'));
        tools.set(tool.name, tool);
        options.signal?.addEventListener('abort', () => { tools.delete(tool.name); refreshList(); });
        refreshList();
        return Promise.resolve(undefined);
      },
    };
    void face.open(face.reader.address);
  };
  call.addEventListener('click', async () => {
    const tool = tools.get(choose.value);
    if (tool === undefined) return;
    let parsed: JsonGroup;
    try { parsed = JSON.parse(args.value || '{}') as JsonGroup; } catch { out.replaceChildren(h('p', { class: 'refusal' }, 'The arguments are not JSON.')); return; }
    const answer = await tool.execute(parsed);
    out.replaceChildren(exchange(`${tool.name} ${JSON.stringify(parsed)}`, JSON.stringify(answer, null, 2), !(typeof answer === 'object' && answer !== null && (answer as JsonGroup).taken === false)));
  });
  if (has()) root.append(h('p', {}, 'This browser has WebMCP: the face above offers its scene to the agent in it.'));
  else {
    const use = h('button', { type: 'button' }, 'Use a stand-in');
    use.addEventListener('click', () => {
      use.remove();
      standIn();
      args.value = '{"name": "Teapot"}';
      root.append(h('p', { class: 'muted' }, 'A stand-in for document.modelContext now takes the tools the face registers, as WebMCP would. Call one as an agent would.'), list, h('div', { class: 'request' }, choose, args, call), out);
      setTimeout(() => { choose.value = 'add'; }, 300);
    });
    root.append(h('p', {}, 'This browser does not have WebMCP. In Chrome it is an origin trial. A stand-in shows what the face offers an agent.'), use);
  }
}

// The app's own source, as a person reads it: the very files the page runs, highlighted.
for (const element of document.querySelectorAll<HTMLElement>('[data-source]')) {
  void fetch(`${element.dataset.source as string}?raw`, { cache: 'no-store' }).then(response => response.text()).then(text => { show(element, text); });
}
// The code beside each door.
for (const element of document.querySelectorAll<HTMLElement>('pre.code:not([data-source])')) show(element, element.textContent ?? '');

// The app's own code, shown and hidden at the top of the page.
{
  const button = document.querySelector<HTMLButtonElement>('.show-app') as HTMLButtonElement;
  const panel = document.getElementById('app-code') as HTMLElement;
  button.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
    button.textContent = panel.hidden ? 'Show the app\'s code' : 'Hide the app\'s code';
  });
}

// Tabs: the chosen one's panel is shown and the others are hidden, still running. The choice is kept in the address:
// a door (#terminal), or one of the ways of the web door (#presenter) or of the model's (#app), which chooses that door too.
const WAYS: { readonly [way: string]: string } = { face: 'web', presenter: 'web', react: 'web', tools: 'model', app: 'model' };
const kept = location.hash.slice(1);
for (const list of document.querySelectorAll<HTMLElement>('[role="tablist"]')) {
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  const choose = (tab: HTMLElement): void => {
    for (const other of tabs) {
      const on = other === tab;
      other.setAttribute('aria-selected', String(on));
      other.tabIndex = on ? 0 : -1;
      (document.getElementById(other.getAttribute('aria-controls') as string) as HTMLElement).hidden = !on;
    }
  };
  list.addEventListener('click', event => {
    const tab = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]');
    if (tab === null) return;
    choose(tab);
    if (['Doors', 'Web', 'MCP'].includes(list.getAttribute('aria-label') ?? '')) history.replaceState(null, '', `#${tab.dataset.door as string}`);
  });
  list.addEventListener('keydown', event => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    const next = tabs[(tabs.indexOf(document.activeElement as HTMLElement) + step + tabs.length) % tabs.length] as HTMLElement;
    next.focus();
    next.click();
  });
  const wanted = list.getAttribute('aria-label') === 'Doors' && WAYS[kept] !== undefined ? WAYS[kept] : kept;
  const first = tabs.find(tab => tab.dataset.door === wanted);
  choose(first ?? tabs[0] as HTMLElement);
}
