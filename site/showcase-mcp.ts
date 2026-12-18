import { show } from './highlight.ts';
import { showcaseFetch } from './runtime.ts';

type Tool = { name: string; description: string; inputSchema: object };
type Reply = { result?: { tools?: Tool[] }; error?: { message: string } };
const element = <T extends HTMLElement>(id: string) => document.getElementById('mcp-' + id) as T;
const select = element<HTMLSelectElement>('tool');
const args = element<HTMLTextAreaElement>('arguments');
const call = element<HTMLButtonElement>('call');
const status = element('status');
const pretty = (value: unknown) => JSON.stringify(value, null, 2);

export function showMcp(endpoint: string, address: string): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let id = 0;
  element('endpoint').textContent = endpoint;
  select.replaceChildren();
  select.disabled = call.disabled = true;
  args.value = '';
  element('description').textContent = '';
  element('schema').textContent = '';
  element('exchange').hidden = true;
  status.textContent = 'Loading tools…';

  async function request(method: string, params: object, display = false): Promise<Reply> {
    const message = {
      jsonrpc: '2.0', id: ++id, method, params: {
        ...params, _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    };
    if (display) {
      element('exchange').hidden = false;
      show(element('sent'), pretty(message));
      element('received').textContent = 'Waiting for the response…';
    }
    const response = await showcaseFetch(endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(message), signal,
    });
    const text = await response.text();
    if (!response.ok) throw new Error('HTTP ' + response.status + ' ' + text);
    const reply = JSON.parse(text) as Reply;
    if (display && !signal.aborted) show(element('received'), pretty(reply));
    return reply;
  }

  async function load(): Promise<void> {
    try {
      const listed = await request('tools/list', {});
      if (signal.aborted) return;
      if (listed.error) throw new Error(listed.error.message);
      const tools = listed.result?.tools ?? [];
      for (const tool of tools) select.add(new Option(tool.name, tool.name));
      if (!tools.length) {
        status.textContent = 'The server lists no tools.';
        return;
      }
      function pick(): void {
        const tool = tools[select.selectedIndex]!;
        element('description').textContent = tool.description;
        show(element('schema'), pretty(tool.inputSchema));
        args.value = pretty(tool.name === 'read' ? { address } : { address, path: [] });
      }
      select.value = tools.find(tool => tool.name === 'read')?.name ?? tools[0]!.name;
      select.onchange = pick;
      pick();
      select.disabled = call.disabled = false;
      status.textContent = '';

      element<HTMLFormElement>('form').onsubmit = async event => {
        event.preventDefault();
        if (call.disabled) return;
        let input: unknown;
        try {
          input = JSON.parse(args.value);
        } catch {
          status.textContent = 'Enter valid JSON arguments.';
          return;
        }
        call.disabled = select.disabled = true;
        status.textContent = '';
        try {
          await request('tools/call', { name: select.value, arguments: input }, true);
        } catch (error) {
          if (!signal.aborted) element('received').textContent = String(error);
        } finally {
          if (!signal.aborted) call.disabled = select.disabled = false;
        }
      };
    } catch (error) {
      if (!signal.aborted) status.textContent = 'Could not list the tools. ' + String(error);
    }
  }

  void load();
  return () => controller.abort();
}
