import { show } from './highlight.ts';
import { showMcp } from './showcase-mcp.ts';
import { showRest } from './showcase-rest.ts';
import { connection, librettoImport, requestSource, serverSource } from './showcase-examples.ts';

const apps = {
  counter: { folder: 'counter', source: 'app.ts', address: '/' },
  order: { folder: 'shop', source: 'app.js', address: '/orders/42' },
  mail: { folder: 'mail', source: 'app.js', address: '/' },
};
type AppName = keyof typeof apps;
type Entry = { door: string; address: string; action: string; taken: boolean; outcome: string };

const choices = document.querySelectorAll<HTMLInputElement>('#app input');
let selectedApp: AppName = 'counter';
const disclosure = document.querySelector<HTMLButtonElement>('.show-app')!;
const sources = document.querySelector<HTMLDialogElement>('#app-code')!;
const appTab = document.querySelector<HTMLButtonElement>('#app-tab')!;
const serverTab = document.querySelector<HTMLButtonElement>('#server-tab')!;
const preview = document.querySelector<HTMLIFrameElement>('#preview')!;
const log = document.querySelector<HTMLOListElement>('#log')!;
const status = document.querySelector<HTMLElement>('#activity-error')!;
let selection = new AbortController();
let size: ResizeObserver | undefined;
let presenter: 'html' | 'generated' | 'custom' = 'generated';
const audiences = ['humans', 'admins', 'programs', 'models'] as const;
let audience: typeof audiences[number] = 'humans';
let mode: 'tui' | 'cli' = 'tui';
const terminal = document.querySelector<HTMLIFrameElement>('#terminal-preview')!;
preview.onload = () => {
  size?.disconnect();
  const body = preview.contentDocument?.body;
  if (!body) return;
  size = new ResizeObserver(() => { preview.style.height = (body.offsetHeight + 2) + 'px'; });
  size.observe(body);
};

disclosure.onclick = () => {
  sources.showModal();
  sources.querySelector<HTMLElement>('[aria-selected="true"]')!.focus();
};
sources.onclose = () => disclosure.focus();

function tabGroup(tabs: HTMLElement[], select: (tab: HTMLElement) => void): void {
  for (const tab of tabs) {
    tab.onclick = () => {
      if (tab.getAttribute('aria-selected') === 'true') return;
      for (const item of tabs) {
        const selected = item === tab;
        item.setAttribute('aria-selected', String(selected));
        item.tabIndex = selected ? 0 : -1;
      }
      select(tab);
    };
    tab.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const available = tabs.filter(item => !item.hidden);
      const step = event.key === 'ArrowLeft' ? -1 : 1;
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1
        : (available.indexOf(tab) + step + available.length) % available.length;
      const target = available[index]!;
      target.focus();
      target.click();
    };
  }
}

tabGroup([appTab, serverTab], tab => {
  document.getElementById('app-source')!.hidden = tab !== appTab;
  document.getElementById('server-source')!.hidden = tab !== serverTab;
});

async function source(id: string, path: string, signal?: AbortSignal): Promise<void> {
  const pane = document.getElementById(id)!;
  pane.textContent = 'Loading…';
  try {
    const response = await fetch(path + '?raw', { signal: signal ?? null });
    if (!response.ok) throw new Error('Could not load ' + path);
    const code = await response.text();
    if (!signal?.aborted) show(pane, code.trimEnd());
  } catch (error) {
    if (!signal?.aborted) pane.textContent = String(error);
  }
}

function activity(entry: Entry): HTMLLIElement {
  const row = document.createElement('li');
  row.className = entry.taken ? 'taken' : 'refused';
  const door = document.createElement('span');
  door.className = 'door';
  door.textContent = entry.door;
  const action = document.createElement('code');
  action.textContent = entry.address + ' · ' + entry.action;
  const outcome = document.createElement('span');
  outcome.className = 'outcome';
  outcome.textContent = entry.outcome;
  row.append(door, action, outcome);
  return row;
}

function followLog(base: string, signal: AbortSignal): void {
  let last = '';
  async function read(): Promise<void> {
    if (signal.aborted) return;
    try {
      const response = await fetch(base + '/activity', { signal });
      if (!response.ok) throw new Error('The activity log could not be read.');
      const text = await response.text();
      if (signal.aborted) return;
      if (text !== last) log.replaceChildren(...(JSON.parse(text) as Entry[]).map(activity));
      last = text;
      status.hidden = true;
    } catch (error) {
      if (signal.aborted) return;
      status.textContent = String(error);
      status.hidden = false;
    }
    if (!signal.aborted) window.setTimeout(read, 750);
  }
  void read();
}

function appLabel(name: AppName): string {
  return Array.from(choices).find(choice => choice.value === name)!.labels![0]!.textContent.trim();
}

function showPresenter(name: AppName): void {
  size?.disconnect();
  preview.style.removeProperty('height');
  const base = '/showcase/' + name;
  const html = presenter === 'html';
  const custom = presenter === 'custom';
  const label = html ? 'Server-rendered HTML' : custom ? 'Custom React app' : 'Generated web app';
  byId('presenter-description').textContent = html
    ? 'The server renders a page after each navigation or form submission.'
    : custom ? 'React renders the scene with a custom layout.'
    : 'Libretto renders the scene in the browser.';
  byId('presenter-terminal').hidden = !html;
  byId('presenter-code-label').textContent = html ? 'Use JavaScript' : 'Use the Libretto library';
  preview.title = appLabel(name) + ' · ' + label;
  if (html) {
    const path = '/html' + (apps[name].address === '/' ? '' : apps[name].address);
    show(byId('presenter-command'), 'libretto localhost:8080' + path + ' html');
    show(byId('client-source'), `location.href = 'http://127.0.0.1:8080${path}'`);
    byId('presenter-setup').textContent = 'Run the JavaScript in a browser.';
    preview.src = base + '/html' + apps[name].address;
    return;
  }
  const counter = name === 'counter';
  const code = custom ? `import {createRoot} from 'react-dom/client'
import {useObjectScene} from '@viliai/libretto/react'
${connection(true)}
const open = () => app.${counter ? 'counterOne({})' : 'order({}, {number: 42})'}

function View() {
    const {scene} = useObjectScene(app, open)
    return scene && <>
        <p>{scene.${counter ? 'counter' : 'order.total'}}</p>
        <button onClick={() => scene.${counter ? 'increment()' : "add({name: 'Strainer'})"}}>
            ${counter ? 'Increment' : 'Add a strainer'}
        </button>
    </>
}

createRoot(document.querySelector('main')).render(<View />)`
    : `import {mount} from '@viliai/libretto/web'
import '@viliai/libretto/web/libretto.css'
${librettoImport}

await mount(document.querySelector('main'), await libretto(8080), {})`;
  show(byId('client-source'), code);
  byId('presenter-setup').textContent = 'Serve a ' + (custom ? 'React' : 'browser')
    + ' build with a <main> at http://127.0.0.1:5173.'
    + (!custom && apps[name].address !== '/' ? ' Open #' + apps[name].address + '.' : '');
  preview.src = base + (custom ? '/custom-presenter' : '/presenter#' + apps[name].address);
}

function showTerminal(name: AppName): void {
  const keyboard = mode === 'tui';
  document.getElementById('terminal-heading')!.textContent = keyboard ? 'Keyboard terminal' : 'Command line';
  document.getElementById('terminal-hint')!.textContent = keyboard
    ? 'Click the terminal or tab into it to use the keyboard.' : 'Type :help to list the commands for this scene.';
  byId('terminal-command').textContent = keyboard ? 'libretto 8080' : 'libretto 8080 engage cli';
  show(byId('terminal-source'), `import {mountTerminal} from '@viliai/libretto/web'
import '@viliai/libretto/web/terminal.css'
${librettoImport}

await mountTerminal(document.querySelector('main'), await libretto(8080), {}, {
    mode: '${mode}',
    address: '${apps[name].address}',
})`);
  terminal.title = appLabel(name) + ' · ' + mode.toUpperCase();
  terminal.src = 'terminal-preview.html?app=' + name + '&mode=' + mode + '#' + apps[name].address;
}

const byId = (id: string) => document.getElementById(id)!;
const entryAddress = (name: AppName) => name === 'counter' ? '/counterOne' : apps[name].address;
let program: 'messages' | 'protocol' | 'objects' | 'rest' = 'messages';
let closeShell: (() => void) | undefined;
const callsLog = byId('calls-log');
const callsForm = document.querySelector<HTMLFormElement>('#calls-form')!;
const callsInput = document.querySelector<HTMLTextAreaElement>('#calls-input')!;
const callsRun = document.querySelector<HTMLButtonElement>('#calls-run')!;

function enterSends(input: HTMLTextAreaElement, form: HTMLFormElement): void {
  input.onkeydown = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    form.requestSubmit();
  };
}
enterSends(callsInput, callsForm);

function showProgram(name: AppName): void {
  closeShell?.();
  closeShell = undefined;
  const messages = program === 'messages';
  byId('messages-panel').hidden = !messages;
  byId('calls-panel').hidden = messages || program === 'rest';
  byId('rest-panel').hidden = program !== 'rest';
  const command = `libretto 8080 engage ${program}`;
  if (program === 'rest') {
    show(byId('rest-command'), 'libretto localhost:8080/rest rest');
    const address = entryAddress(name);
    show(byId('rest-source'), requestSource('/rest' + (address === '/' ? '' : address)));
    closeShell = showRest('/showcase/' + name + '/rest', entryAddress(name));
    return;
  }
  if (messages) {
    show(byId('messages-command'), command);
    show(byId('messages-source'), requestSource('/', { read: { address: entryAddress(name) } }));
    showMessages(name);
    return;
  }

  const door = program;
  byId('calls-panel').setAttribute('aria-labelledby', door + '-tab');
  const objects = door === 'objects';
  show(byId('calls-command'), command);
  show(byId('calls-code'), connection(objects));
  const prompt = objects ? 'o> ' : 'p> ';
  byId('calls-prompt').textContent = prompt;
  callsInput.setAttribute('aria-label', 'JavaScript');
  callsInput.value = '';
  callsInput.placeholder = objects
    ? `await app.$open('${entryAddress(name)}')`
    : `await app.read({address: '${entryAddress(name)}'})`;
  callsLog.replaceChildren();
  callsRun.disabled = true;

  const channel = new MessageChannel();
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.sandbox.add('allow-scripts');
  frame.src = '/showcase/program-repl';
  const pending = new AbortController();
  closeShell = () => {
    pending.abort();
    callsRun.disabled = true;
    frame.remove();
    channel.port1.close();
  };
  const append = (text: string) => {
    const line = document.createElement('pre');
    show(line, text);
    callsLog.append(line);
    callsLog.scrollTop = callsLog.scrollHeight;
  };
  frame.onload = () => frame.contentWindow?.postMessage(door, '*', [channel.port2]);
  channel.port1.onmessage = async ({ data }) => {
    if (data.type === 'ready') callsRun.disabled = false;
    if (data.type === 'output' && typeof data.text === 'string') append(data.text);
    if (data.type !== 'post' || typeof data.body !== 'string' || typeof data.id !== 'number') return;
    try {
      const response = await fetch('/showcase/' + name + '/messages', {
        method: 'POST', headers: { 'content-type': 'application/json', 'showcase-door': door },
        body: data.body, signal: pending.signal,
      });
      const text = await response.text();
      channel.port1.postMessage({ type: 'reply', id: data.id, status: response.status, text });
    } catch (error) {
      if (!pending.signal.aborted) channel.port1.postMessage({ type: 'reply', id: data.id, error: String(error) });
    }
  };
  byId('calls-restart').onclick = () => showProgram(name);
  callsForm.onsubmit = event => {
    event.preventDefault();
    const input = callsInput.value.trim();
    if (callsRun.disabled || !input) return;
    callsRun.disabled = true;
    append(prompt + input);
    channel.port1.postMessage({ type: 'run', command: input });
    callsInput.value = '';
    callsInput.focus();
  };
  document.body.append(frame);
}

const messageForm = document.querySelector<HTMLFormElement>('#message-form')!;
const messageInput = document.querySelector<HTMLTextAreaElement>('#message-input')!;
const messageLog = byId('message-log');
let messagesApp: AppName | undefined;
let messagesView: AbortController | undefined;

enterSends(messageInput, messageForm);

function showMessages(name: AppName): void {
  if (messagesApp === name) return;
  messagesApp = name;
  messagesView?.abort();
  messagesView = new AbortController();
  const { signal } = messagesView;
  messageLog.replaceChildren();
  const address = entryAddress(name);
  messageInput.value = JSON.stringify({ id: 1, read: { address } });

  messageForm.onsubmit = async event => {
    event.preventDefault();
    const body = messageInput.value;
    if (!body.trim()) return;
    const request = document.createElement('pre');
    request.textContent = '> ' + body;
    const answer = document.createElement('pre');
    answer.textContent = 'Waiting for the answer…';
    messageLog.append(request, answer);
    messageLog.scrollTop = messageLog.scrollHeight;
    messageInput.value = '';
    messageInput.focus();

    try {
      const response = await fetch('/showcase/' + name + '/messages', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body, signal,
      });
      const raw = await response.text();
      const text = response.headers.get('content-type')?.includes('application/json')
        ? JSON.stringify(JSON.parse(raw), null, 2) : raw;
      show(answer, response.ok ? text : 'HTTP ' + response.status + '\n' + text);
    } catch (error) {
      if (!signal.aborted) answer.textContent = String(error);
    }
  };
}

let webmcp = false;

function showModel(name: AppName): void {
  const endpoint = location.origin + '/showcase/' + name + '/mcp';
  const frame = document.querySelector<HTMLIFrameElement>('#webmcp-preview')!;
  byId('mcp-panel').hidden = webmcp;
  byId('webmcp-panel').hidden = !webmcp;
  if (webmcp) {
    const url = 'webmcp.html?app=' + name + '#' + entryAddress(name);
    (byId('webmcp-link') as HTMLAnchorElement).href = url;
    frame.src = url;
    closeShell = () => frame.removeAttribute('src');
    show(byId('webmcp-source'), `import {mount} from '@viliai/libretto/web'
import '@viliai/libretto/web/libretto.css'
${librettoImport}

await mount(document.querySelector('main'), await libretto(8080), {}, {webmcp: true})`);
    return;
  }
  const inspector = byId('mcp-inspector') as HTMLAnchorElement;
  inspector.href = '/showcase/' + name + '/inspector';
  inspector.parentElement!.hidden = location.protocol !== 'http:'
    || !['127.0.0.1', 'localhost'].includes(location.hostname);
  show(byId('mcp-command'), 'libretto localhost:8080/mcp mcp');
  show(byId('mcp-source'), requestSource('/mcp', {
    jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'read', arguments: { address: entryAddress(name) }, _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    } },
  }));
  closeShell = showMcp(endpoint, entryAddress(name));
}

function showDoor(name: AppName): void {
  closeShell?.();
  closeShell = undefined;
  if (audience === 'humans') {
    terminal.removeAttribute('src');
    showPresenter(name);
  } else if (audience === 'admins') {
    preview.removeAttribute('src');
    showTerminal(name);
  } else {
    preview.removeAttribute('src');
    terminal.removeAttribute('src');
    if (audience === 'models') showModel(name); else showProgram(name);
  }
}

tabGroup(audiences.map(id => byId(id + '-tab')), tab => {
  audience = audiences.find(id => id + '-tab' === tab.id)!;
  for (const id of audiences) byId(id).hidden = id !== audience;
  showDoor(selectedApp);
});
tabGroup(['mcp-tab', 'webmcp-tab'].map(byId), tab => {
  webmcp = tab.id === 'webmcp-tab';
  showDoor(selectedApp);
});
const programTabs = ['messages', 'protocol', 'objects', 'rest'] as const;
tabGroup(programTabs.map(id => byId(id + '-tab')), tab => {
  program = programTabs.find(id => id + '-tab' === tab.id)!;
  showProgram(selectedApp);
});
tabGroup(['default-tab', 'html-tab', 'custom-tab'].map(byId), tab => {
  presenter = tab.id === 'html-tab' ? 'html' : tab.id === 'custom-tab' ? 'custom' : 'generated';
  byId('presenter-panel').setAttribute('aria-labelledby', tab.id);
  showPresenter(selectedApp);
});
tabGroup(['tui-tab', 'cli-tab'].map(byId), tab => {
  mode = tab.id === 'tui-tab' ? 'tui' : 'cli';
  byId('terminal-panel').setAttribute('aria-labelledby', tab.id);
  showTerminal(selectedApp);
});
byId('restart-terminal').onclick = () => terminal.contentWindow?.location.reload();

function selectApp(name: AppName): void {
  selection.abort();
  selection = new AbortController();
  const { signal } = selection;
  const app = apps[name];
  const customTab = byId('custom-tab');
  customTab.hidden = name === 'mail';
  if (customTab.hidden && presenter === 'custom') {
    presenter = 'generated';
    customTab.setAttribute('aria-selected', 'false');
    customTab.tabIndex = -1;
    byId('default-tab').setAttribute('aria-selected', 'true');
    byId('default-tab').tabIndex = 0;
    byId('presenter-panel').setAttribute('aria-labelledby', 'default-tab');
  }
  const base = '/showcase/' + name;
  byId('messages-endpoint').textContent = location.origin + base + '/messages';
  selectedApp = name;
  for (const choice of choices) choice.checked = choice.value === name;
  byId('code-heading').textContent = appLabel(name) + ' code';
  appTab.textContent = app.source;
  void source('app-source', '../examples/' + app.folder + '/' + app.source, signal);
  show(byId('server-source'), serverSource(app.source));
  showDoor(name);
  log.replaceChildren();
  status.hidden = true;
  followLog(base, signal);
}

for (const choice of choices) choice.onchange = () => {
  const name = choice.value as AppName;
  const url = new URL(location.href);
  url.searchParams.set('app', name);
  history.replaceState(null, '', url);
  selectApp(name);
};
const query = new URLSearchParams(location.search);
const requested = query.get('app');
selectApp(requested === 'order' || requested === 'mail' ? requested : 'counter');
