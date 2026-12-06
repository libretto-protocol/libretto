import { show } from './highlight.ts';

const apps = {
  counter: { port: 8791, folder: 'counter', source: 'app.ts', address: '/' },
  order: { port: 8792, folder: 'shop', source: 'app.js', address: '/orders/42' },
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
const presenterTabs = ['default-tab', 'custom-tab'].map(id => document.getElementById(id)!);
let presenterTab = presenterTabs[0]!;
let presenterSource = new AbortController();
const stylesheet = document.querySelector<HTMLAnchorElement>('#presenter-style')!;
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

const tabs = [appTab, serverTab];
for (const tab of tabs) {
  tab.onclick = () => {
    for (const item of tabs) {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
      document.getElementById(item.getAttribute('aria-controls')!)!.hidden = !selected;
    }
  };
  tab.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const target = event.key === 'Home' ? appTab : event.key === 'End' ? serverTab : tab === appTab ? serverTab : appTab;
    target.focus();
    target.click();
  };
}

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

function showPresenter(name: AppName, address: string): void {
  presenterSource.abort();
  presenterSource = new AbortController();
  const custom = presenterTab.id === 'custom-tab';
  const file = name + (custom ? '-custom' : '-presenter');
  void source('client-source', file + (custom ? '.jsx' : '.js'), presenterSource.signal);
  document.getElementById('presenter-entry')!.hidden = !custom;
  if (custom) void source('presenter-html', 'react-presenter.html', presenterSource.signal);
  stylesheet.hidden = !custom;
  stylesheet.href = file + '.css';
  preview.title = picker.selectedOptions[0]!.text + ' · ' + presenterTab.textContent;
  preview.src = '/showcase/' + name + (custom ? '/custom-presenter#' : '/presenter#') + address;
}

for (const tab of presenterTabs) {
  tab.onclick = () => {
    if (tab === presenterTab) return;
    presenterTab = tab;
    for (const each of presenterTabs) {
      each.setAttribute('aria-selected', String(each === tab));
      each.tabIndex = each === tab ? 0 : -1;
    }
    document.getElementById('presenter-panel')!.setAttribute('aria-labelledby', tab.id);
    const name = picker.value as AppName;
    const current = preview.contentWindow?.location;
    const address = current?.pathname.startsWith('/showcase/' + name + '/')
      ? current.hash.slice(1) : '';
    showPresenter(name, address || apps[name].address);
  };
  tab.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const target = event.key === 'Home' ? presenterTabs[0] : event.key === 'End'
      ? presenterTabs[1] : presenterTabs.find(each => each !== tab);
    target?.focus();
    target?.click();
  };
}

function selectApp(name: AppName): void {
  selection.abort();
  selection = new AbortController();
  const { signal } = selection;
  const app = apps[name];
  const base = '/showcase/' + name;
  document.getElementById('standalone-url')!.textContent = 'http://127.0.0.1:' + app.port + '/messages';
  picker.value = name;
  appTab.textContent = app.source;
  void source('app-source', '../examples/' + app.folder + '/' + app.source, signal);
  void source('server-source', '../examples/' + app.folder + '/server.ts', signal);
  showPresenter(name, app.address);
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
selectApp(new URLSearchParams(location.search).get('app') === 'order' ? 'order' : 'counter');
