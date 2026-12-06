import { libretto, type JsonGroup } from '../src/index.ts';
import { show } from './highlight.ts';

const apps = {
  counter: { port: 8791, folder: 'counter', source: 'app.ts', server: 'server.ts', address: '/' },
  order: { port: 8792, folder: 'shop', source: 'app.js', server: 'server.ts', address: '/orders/42' },
  mail: { port: 8793, folder: 'mail', source: 'app.js', server: 'server.js', address: '/' },
};
type AppName = keyof typeof apps;
type Entry = { door: string; address: string; action: string; taken: boolean; outcome: string };

const picker = document.querySelector<HTMLSelectElement>('#app')!;
const disclosure = document.querySelector<HTMLButtonElement>('.show-app')!;
const sources = document.querySelector<HTMLElement>('#app-code')!;
const appTab = document.querySelector<HTMLButtonElement>('#app-tab')!;
const serverTab = document.querySelector<HTMLButtonElement>('#server-tab')!;
const preview = document.querySelector<HTMLIFrameElement>('#preview')!;
const log = document.querySelector<HTMLOListElement>('#log')!;
const status = document.querySelector<HTMLElement>('#activity-error')!;
let selection = new AbortController();
let size: ResizeObserver | undefined;
let custom = false;
const audiences = ['humans', 'admins', 'programs'] as const;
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
  sources.hidden = !sources.hidden;
  disclosure.setAttribute('aria-expanded', String(!sources.hidden));
  disclosure.textContent = sources.hidden ? 'Show the app’s code' : 'Hide the app’s code';
};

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

function showPresenter(name: AppName): void {
  const connect = localApp(name);
  const address = name === 'counter' ? '/counterOne' : apps[name].address;
  const code = custom
    ? `import {createRoot} from 'react-dom/client'
import {useObjectScene} from '@viliai/libretto/react'
${connect}

const objects = app.toObjects()
const open = () => objects.$open('${address}', {})

function App() {
    const {scene} = useObjectScene(objects, open)
    return scene ? <p>{scene.${name === 'counter' ? 'counter' : 'order.total'}}</p> : null
}

createRoot(document.querySelector('main')).render(<App />)`
    : `import {mount} from '@viliai/libretto/web'
${connect}

await mount(document.querySelector('main'), app, {})`;
  show(byId('client-source'), code);
  byId('presenter-setup').textContent = custom
    ? 'Use a React build with a <main> element.'
    : 'Use a browser build with a <main> element. Open the scene by its hash, such as #' + address + '.';
  preview.title = picker.selectedOptions[0]!.text + ' · ' + (custom ? 'Custom presenter' : 'Default presenter');
  preview.src = '/showcase/' + name + (custom ? '/custom-presenter' : '/presenter#' + apps[name].address);
}

function showTerminal(name: AppName): void {
  const keyboard = mode === 'tui';
  document.getElementById('terminal-heading')!.textContent = keyboard ? 'Keyboard terminal' : 'Command line';
  document.getElementById('terminal-hint')!.textContent = keyboard
    ? 'Click the terminal or tab into it to use the keyboard.' : 'Type :help to list the commands for this scene.';
  byId('terminal-command').textContent = `libretto ${localEndpoint(name)} engage ${mode}`;
  show(byId('terminal-source'), `import {mountTerminal} from '@viliai/libretto/web'
${localApp(name)}

await mountTerminal(document.querySelector('main'), app, {}, {
    mode: '${mode}',
    address: '${apps[name].address}',
})`);
  terminal.title = picker.selectedOptions[0]!.text + ' · ' + mode.toUpperCase();
  terminal.src = 'terminal-preview.html?app=' + name + '&mode=' + mode + '#' + apps[name].address;
}

const byId = (id: string) => document.getElementById(id)!;
const localEndpoint = (name: AppName) => `http://127.0.0.1:${apps[name].port}/messages`;
const localApp = (name: AppName) => `import {libretto} from '@viliai/libretto'
import scenes from './${apps[name].source}'

const app = await libretto(scenes)`;
const examples: Record<AppName, {
  address: string; path: string[]; input: JsonGroup; label: string; method: string;
}> = {
  counter: {
    address: '/counterOne', path: ['increment'], input: { step: 1 },
    label: 'Increment by 1', method: 'scene.increment',
  },
  order: {
    address: '/orders/42', path: ['add'], input: { name: 'Strainer', quantity: 1 },
    label: 'Add a strainer', method: 'scene.add',
  },
  mail: {
    address: '/', path: ['navigation', 'value', 'compose', 'open'], input: {},
    label: 'Open New mail', method: "scene.navigation.value.find(row => row.id === 'compose').open",
  },
};
let program: 'messages' | 'protocol' | 'objects' = 'messages';
let callsView = new AbortController();
const callsRead = document.querySelector<HTMLButtonElement>('#calls-read')!;
const callsAct = document.querySelector<HTMLButtonElement>('#calls-act')!;

function showProgram(name: AppName): void {
  callsView.abort();
  callsView = new AbortController();
  const { signal } = callsView;
  const { address, path, input, label, method } = examples[name];
  const objects = program === 'objects';
  byId('messages-panel').hidden = program !== 'messages';
  byId('calls-panel').hidden = program === 'messages';
  byId('calls-panel').setAttribute('aria-labelledby', program + '-tab');
  if (program === 'messages') {
    byId('messages-command').textContent = `libretto ${localEndpoint(name)} engage messages`;
    showMessages(name);
    return;
  }

  const result = byId('calls-result');
  result.textContent = 'Choose an operation.';
  callsRead.textContent = objects ? 'Open scene' : 'Read scene';
  callsAct.textContent = label;
  callsRead.disabled = callsAct.disabled = false;
  const request = { address, path, input };
  const code = objects
    ? `const scene = await app.toObjects().$open('${address}', {})
try {
    console.log(scene)
    console.log(await ${method}(${JSON.stringify(input)}))
} finally {
    scene.$close()
}`
    : `console.log(await app.read({}, {address: '${address}'}))
console.log(await app.act({}, ${JSON.stringify(request, null, 4)}))`;
  show(byId('calls-code'), localApp(name) + '\n\n' + code);

  async function run(act: boolean): Promise<void> {
    callsRead.disabled = callsAct.disabled = true;
    result.textContent = 'Waiting for the answer…';
    try {
      const app = await libretto('/showcase/' + name + '/messages', {
        headers: { 'showcase-door': objects ? 'objects' : 'protocol' },
      });
      try {
        if (signal.aborted) return;
        let answer: unknown;
        if (objects) {
          const scene = await app.toObjects().$open(address, {});
          try {
            if (signal.aborted) return;
            if (act) {
              let member: unknown = scene;
              for (const step of path) {
                member = Array.isArray(member) ? member.find(row => row.id === step)
                  : (member as Record<string, unknown> | undefined)?.[step];
              }
              if (typeof member !== 'function') throw new Error('The action is unavailable.');
              answer = { answer: await member(input), scene };
            } else answer = scene;
          } finally {
            scene.$close();
          }
        } else answer = act ? await app.act({}, request) : await app.read({}, { address });
        if (!signal.aborted) result.textContent = JSON.stringify(answer, (_key, value: unknown) =>
          typeof value === 'function' ? '[Function]' : value, 2);
      } finally {
        await app.close();
      }
    } catch (error) {
      if (!signal.aborted) result.textContent = String(error);
    } finally {
      if (!signal.aborted) callsRead.disabled = callsAct.disabled = false;
    }
  }

  callsRead.onclick = () => void run(false);
  callsAct.onclick = () => void run(true);
}

const messageForm = document.querySelector<HTMLFormElement>('#message-form')!;
const messageInput = document.querySelector<HTMLTextAreaElement>('#message-input')!;
const messageLog = byId('message-log');
let messagesApp: AppName | undefined;
let messagesView: AbortController | undefined;

messageInput.onkeydown = event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  messageForm.requestSubmit();
};

function showMessages(name: AppName): void {
  if (messagesApp === name) return;
  messagesApp = name;
  messagesView?.abort();
  messagesView = new AbortController();
  const { signal } = messagesView;
  messageLog.replaceChildren();
  const { address } = examples[name];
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
      answer.textContent = response.ok ? text : 'HTTP ' + response.status + '\n' + text;
    } catch (error) {
      if (!signal.aborted) answer.textContent = String(error);
    }
  };
}

function showDoor(name: AppName): void {
  callsView.abort();
  if (audience === 'humans') {
    terminal.removeAttribute('src');
    showPresenter(name);
  } else if (audience === 'admins') {
    preview.removeAttribute('src');
    showTerminal(name);
  } else {
    preview.removeAttribute('src');
    terminal.removeAttribute('src');
    showProgram(name);
  }
}

tabGroup(audiences.map(id => byId(id + '-tab')), tab => {
  audience = audiences.find(id => id + '-tab' === tab.id)!;
  for (const id of audiences) byId(id).hidden = id !== audience;
  showDoor(picker.value as AppName);
});
tabGroup(['messages-tab', 'protocol-tab', 'objects-tab'].map(byId), tab => {
  program = tab.id === 'objects-tab' ? 'objects' : tab.id === 'protocol-tab' ? 'protocol' : 'messages';
  showProgram(picker.value as AppName);
});
tabGroup(['default-tab', 'custom-tab'].map(byId), tab => {
  custom = tab.id === 'custom-tab';
  byId('presenter-panel').setAttribute('aria-labelledby', tab.id);
  showPresenter(picker.value as AppName);
});
tabGroup(['tui-tab', 'cli-tab'].map(byId), tab => {
  mode = tab.id === 'tui-tab' ? 'tui' : 'cli';
  byId('terminal-panel').setAttribute('aria-labelledby', tab.id);
  showTerminal(picker.value as AppName);
});
byId('restart-terminal').onclick = () => terminal.contentWindow?.location.reload();

function selectApp(name: AppName): void {
  selection.abort();
  selection = new AbortController();
  const { signal } = selection;
  const app = apps[name];
  const customTab = byId('custom-tab');
  customTab.hidden = name === 'mail';
  if (customTab.hidden && custom) {
    custom = false;
    customTab.setAttribute('aria-selected', 'false');
    customTab.tabIndex = -1;
    byId('default-tab').setAttribute('aria-selected', 'true');
    byId('default-tab').tabIndex = 0;
    byId('presenter-panel').setAttribute('aria-labelledby', 'default-tab');
  }
  const base = '/showcase/' + name;
  for (const endpoint of document.querySelectorAll('[data-live-endpoint]')) {
    endpoint.textContent = location.origin + base + '/messages';
  }
  picker.value = name;
  appTab.textContent = app.source;
  void source('app-source', '../examples/' + app.folder + '/' + app.source, signal);
  void source('server-source', '../examples/' + app.folder + '/' + app.server, signal);
  showDoor(name);
  log.replaceChildren();
  status.hidden = true;
  followLog(base, signal);
}

picker.onchange = () => {
  const url = new URL(location.href);
  url.searchParams.set('app', picker.value);
  history.replaceState(null, '', url);
  selectApp(picker.value as AppName);
};
const requested = new URLSearchParams(location.search).get('app');
selectApp(requested === 'order' || requested === 'mail' ? requested : 'counter');
