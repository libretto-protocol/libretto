/**
 * A stand-in for a chat host that draws MCP Apps (2026-01-26), as small as it can be: it plays the model's part by
 * calling `show`, reads the page the tool names, draws it in a frame sandboxed with scripts alone, answers the page's
 * opening, hands it the call's input and result, passes its calls of tools on to the server, and fits the frame to
 * the page's height. A real host also keeps the page on an origin of its own, behind a proxy, which this does not.
 */
import { show } from './highlight.ts';
import { showcaseFetch } from './runtime.ts';

type Group = { [name: string]: unknown };
const element = <T extends HTMLElement>(id: string) => document.getElementById('mcp-app-' + id) as T;
const isObject = (value: unknown): value is Group => value !== null && typeof value === 'object' && !Array.isArray(value);
const TALLEST = 900;

export function showMcpApp(endpoint: string, address: string): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const frame = element<HTMLIFrameElement>('frame');
  const status = element('status');
  const log = element('log');
  const heard: string[] = [];
  const note = (from: string, message: Group): void => {
    if (signal.aborted) return;
    const said = { ...message };
    // The page itself is long, and the log shows what is said about it.
    if (isObject(said.params) && typeof said.params.html === 'string') said.params = { ...said.params, html: '…' };
    heard.push(from + ' ' + JSON.stringify(said));
    if (heard.length > 60) heard.shift();
    show(log, heard.join('\n'));
  };
  let id = 0;
  const server = async (method: string, params: Group): Promise<Group> => {
    const message = {
      jsonrpc: '2.0', id: ++id, method, params: {
        ...params, _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } },
        },
      },
    };
    const response = await showcaseFetch(endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json', 'showcase-door': 'mcp-app' },
      body: JSON.stringify(message), signal,
    });
    const reply = await response.json() as Group;
    if (!response.ok && reply.error === undefined) throw new Error('HTTP ' + response.status);
    return reply;
  };
  const toPage = (message: Group): void => {
    note('host →', message);
    frame.contentWindow?.postMessage({ jsonrpc: '2.0', ...message }, '*');
  };
  const theme = (): 'light' | 'dark' => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const themeObserver = new MutationObserver(() => {
    toPage({ method: 'ui/notifications/host-context-changed', params: { theme: theme() } });
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  let result: Group = {};
  const listen = async (event: MessageEvent): Promise<void> => {
    if (event.source !== frame.contentWindow) return;
    const message = event.data as Group;
    if (!isObject(message) || message.jsonrpc !== '2.0') return;
    note('page →', message);
    const method = typeof message.method === 'string' ? message.method : undefined;
    const params = isObject(message.params) ? message.params : {};
    if (method === undefined) return;
    switch (method) {
      case 'ui/initialize':
        return toPage({ id: message.id, result: {
          protocolVersion: '2026-01-26',
          hostInfo: { name: 'libretto-showcase', version: '0' },
          hostCapabilities: { serverTools: {} },
          hostContext: { theme: theme(), displayMode: 'inline', availableDisplayModes: ['inline'], containerDimensions: { maxHeight: TALLEST } },
        } });
      case 'ui/notifications/initialized':
        toPage({ method: 'ui/notifications/tool-input', params: { arguments: { address } } });
        return toPage({ method: 'ui/notifications/tool-result', params: result });
      case 'ui/notifications/size-changed':
        if (typeof params.height === 'number') frame.style.height = Math.min(params.height + 2, TALLEST) + 'px';
        return;
      case 'tools/call':
      case 'resources/read':
        try {
          const answer = await server(method, params);
          if (!signal.aborted) toPage(answer.error === undefined ? { id: message.id, result: answer.result } : { id: message.id, error: answer.error });
        } catch (error) {
          if (!signal.aborted) toPage({ id: message.id, error: { code: -32603, message: String(error) } });
        }
        return;
      case 'ping':
        return toPage({ id: message.id, result: {} });
      default:
        if (message.id !== undefined) toPage({ id: message.id, error: { code: -32601, message: 'This host does not do ' + method + '.' } });
    }
  };
  const listener = (event: MessageEvent): void => { void listen(event); };
  window.addEventListener('message', listener);

  heard.length = 0;
  log.textContent = '';
  frame.removeAttribute('srcdoc');
  frame.style.height = '';
  status.textContent = 'The model calls show with ' + JSON.stringify({ address }) + '…';
  void (async () => {
    try {
      const called = await server('tools/call', { name: 'show', arguments: { address } });
      if (!isObject(called.result)) throw new Error(JSON.stringify(called.error));
      result = called.result;
      const tool = ((await server('tools/list', {})).result as { tools: Group[] }).tools.find(each => each.name === 'show');
      const uri = isObject(tool?._meta) && isObject(tool._meta.ui) ? tool._meta.ui.resourceUri : undefined;
      const read = await server('resources/read', { uri });
      const contents = isObject(read.result) && Array.isArray(read.result.contents) ? read.result.contents[0] as Group : undefined;
      if (signal.aborted) return;
      if (typeof contents?.text !== 'string') throw new Error('The server gave no page for ' + String(uri) + '.');
      status.textContent = 'The host draws ' + String(uri) + ' for that call, in a sandboxed frame.';
      frame.srcdoc = contents.text;
    } catch (error) {
      if (!signal.aborted) status.textContent = 'Could not show the scene. ' + String(error);
    }
  })();

  return () => {
    controller.abort();
    themeObserver.disconnect();
    window.removeEventListener('message', listener);
    frame.removeAttribute('srcdoc');
  };
}
