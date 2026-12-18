import { libretto } from '../src/index.ts';
import { mount, webPresenter } from '../web/index.ts';
import { show } from './highlight.ts';
import { showcaseHost } from './runtime.ts';

type Tool = { name: string };
type ModelContext = EventTarget & {
  getTools(): Promise<Tool[]>;
  executeTool(tool: Tool, input: object): Promise<unknown>;
};
const requested = new URLSearchParams(location.search).get('app');
const name = requested === 'order' || requested === 'mail' ? requested : 'counter';
const status = document.getElementById('webmcp-status')!;
const model = (document as Document & { modelContext?: ModelContext }).modelContext;
const details = document.querySelector<HTMLDetailsElement>('#webmcp-tools')!;
const select = details.querySelector('select')!;
const input = details.querySelector('textarea')!;
const output = details.querySelector('pre')!;
const button = details.querySelector('button')!;
let tools: Tool[] = [];

async function list(): Promise<void> {
  if (!model) return;
  const current = select.value;
  tools = await model.getTools();
  select.replaceChildren(...tools.map(tool => new Option(tool.name, tool.name)));
  if (tools.some(tool => tool.name === current)) select.value = current;
  button.disabled = !tools.length;
  status.textContent = tools.length ? 'WebMCP tools are available to this tab.' : 'Waiting for browser tools…';
}

if (model) {
  details.hidden = false;
  model.addEventListener('toolchange', () => { void list().catch(error => { status.textContent = String(error); }); });
  details.querySelector('form')!.onsubmit = async event => {
    event.preventDefault();
    const tool = tools[select.selectedIndex];
    if (!tool) return;
    try {
      const answer = await model.executeTool(tool, JSON.parse(input.value));
      if (typeof answer === 'string') {
        try {
          show(output, JSON.stringify(JSON.parse(answer), null, 2));
        } catch {
          show(output, answer);
        }
      } else show(output, JSON.stringify(answer, null, 2) ?? '');
    } catch (error) {
      output.textContent = String(error);
    }
  };
} else status.textContent = 'WebMCP is unavailable in this browser. The scene remains interactive.';

try {
  const host = showcaseHost();
  const app = host
    ? await host.connect(name, 'webmcp')
    : await libretto('/showcase/' + name + '/messages', { headers: { 'showcase-door': 'webmcp' } });
  const mounted = await mount(document.querySelector('main')!, app, {}, { presenter: webPresenter, webmcp: true });
  const refresh = window.setInterval(() => {
    if (!document.hidden) void app.changed().catch(error => { status.textContent = String(error); });
  }, 1000);
  addEventListener('pagehide', () => {
    clearInterval(refresh);
    mounted.close();
    void app.close();
  }, { once: true });
  await list();
} catch (error) {
  status.textContent = String(error);
}
