/**
 * The face as a page a host draws in a conversation (bindings/mcp.md section 7c; MCP Apps, 2026-01-26). The host
 * shows it for a call of the tool `show`, and it draws the scene that call named. Whatever the person does there goes
 * back through the host as calls of the same four tools a model uses, so the person and the model read one tree.
 *
 * It talks to the host by JSON-RPC over `postMessage`, and to nothing else: the page has no network of its own. It is
 * built into one HTML document with the face, its look and the app's presenters (node/face-app.ts).
 */
import { seatedOverTools, answerOf } from '../src/mcp-reader.ts';
import type { JsonGroup } from '../src/types.ts';
import { mount, type Face } from './face.ts';
import { presenters } from './present.ts';

type Message = { readonly jsonrpc?: string; readonly id?: number | string; readonly method?: string; readonly params?: JsonGroup; readonly result?: JsonGroup; readonly error?: { readonly message?: string } };

const isObject = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);

// The requests sent to the host that wait for their answers, by their ids.
const waiting = new Map<number, { resolve: (result: JsonGroup) => void; reject: (error: Error) => void }>();
let sent = 0;
const post = (message: JsonGroup): void => { window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*'); };
const request = (method: string, params: JsonGroup): Promise<JsonGroup> => new Promise((resolve, reject) => {
  const id = ++sent;
  waiting.set(id, { resolve, reject });
  post({ id, method, params });
});

let face: Face | undefined;
let wanted: string | undefined;
const root = document.getElementById('face') as HTMLElement;

/** Opens the scene a call of `show` named, once: the person moves on from there in the page. */
function open(address: string): void {
  if (face !== undefined) return;
  face = mount(root, {
    // A call of a tool from the page goes through the host to the server that gave the page, as the model's does.
    seated: seatedOverTools(async (name, args) => {
      try {
        return answerOf(await request('tools/call', { name, arguments: args }));
      } catch (error) {
        return { sentence: error instanceof Error ? error.message : 'The host did not pass the call on.', code: 'broken' };
      }
    }),
    address,
    presenters: presenters(),
  });
}

/** The host's theme, where it says one, over the system's. */
const theme = (context: unknown): void => {
  if (isObject(context) && (context.theme === 'light' || context.theme === 'dark')) document.documentElement.dataset.theme = context.theme;
};

window.addEventListener('message', event => {
  if (event.source !== window.parent) return;
  const message = event.data as Message;
  if (!isObject(message) || message.jsonrpc !== '2.0') return;
  if (message.method === undefined) {
    // An answer to a request of the page's.
    const waiter = typeof message.id === 'number' ? waiting.get(message.id) : undefined;
    if (waiter === undefined) return;
    waiting.delete(message.id as number);
    if (isObject(message.error)) waiter.reject(new Error(typeof message.error.message === 'string' ? message.error.message : 'The host refused.'));
    else waiter.resolve(isObject(message.result) ? message.result : {});
    return;
  }
  const params = isObject(message.params) ? message.params : {};
  switch (message.method) {
    case 'ui/notifications/tool-input': {
      const args = isObject(params.arguments) ? params.arguments : {};
      if (typeof args.address === 'string') {
        wanted = args.address;
        open(wanted);
      }
      return;
    }
    case 'ui/notifications/tool-result': {
      // A host that gives no input still gives the result, whose answer names no address: the first scene is opened.
      if (wanted === undefined) open('/');
      return;
    }
    case 'ui/notifications/host-context-changed':
      theme(params);
      return;
    case 'ui/resource-teardown':
      face?.close();
      if (message.id !== undefined) post({ id: message.id, result: {} });
      return;
    case 'ping':
      if (message.id !== undefined) post({ id: message.id, result: {} });
      return;
    default:
      if (message.id !== undefined) post({ id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } });
  }
});

// The page says how tall it is, so that a host that fits its frame to the page can.
new ResizeObserver(() => {
  post({ method: 'ui/notifications/size-changed', params: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight } });
}).observe(document.documentElement);

const begun = await request('ui/initialize', {
  protocolVersion: '2026-01-26',
  appInfo: { name: 'libretto-face', version: '0.1.0' },
  appCapabilities: {},
});
theme(begun.hostContext);
post({ method: 'ui/notifications/initialized', params: {} });
