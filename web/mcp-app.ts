/**
 * The scene drawn for the person in a conversation (bindings/mcp.md section 7c; MCP Apps, 2026-01-26). A host that
 * draws MCP Apps shows this page in a sandboxed frame beside a call of the tool `show`, and the page draws the scene
 * that call named, with `mount`. Whatever the person does there goes back through the host as calls of the tools a
 * model calls, `read`, `act`, `destroy` and `check`, so the person and the model read one tree as one seat.
 *
 * The page talks to the host by JSON-RPC over `postMessage`, and to nothing else: a frame loads nothing from elsewhere,
 * so the page is bundled into one HTML document, which the binding is given as `page`.
 *
 *     await mountMcpApp(document.querySelector('main'), { presenter: webPresenter })
 */
import { libretto } from '../src/libretto.ts';
import type { ProtocolOf } from '../src/watched.ts';
import type { ActAnswer, CheckAnswer, Json, JsonGroup, ReadAnswer, ReadRequest } from '../src/types.ts';
import { mount, type MountOptions, type Mounted } from './mount.ts';

/** The version of MCP Apps this page speaks. */
const APPS = '2026-01-26';
/** The longest a read is held through the host, in seconds; the server may hold it for less. */
const HELD = 20;

type Message = { readonly jsonrpc?: unknown; readonly id?: unknown; readonly method?: unknown; readonly params?: unknown; readonly result?: unknown; readonly error?: unknown };

const isObject = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Draws the scene a call of `show` named, in a page a host draws, until the host takes the page away or `close`.
 * It resolves once the host has said which scene; links move the page on from there.
 */
export async function mountMcpApp(element: HTMLElement, options: Omit<MountOptions, 'webmcp'>): Promise<Mounted> {
  if (options?.presenter === undefined) throw new Error('Give a presenter, such as webPresenter.');
  const host = window.parent;
  const waiting = new Map<number, { resolve: (result: JsonGroup) => void; reject: (error: Error) => void }>();
  let sent = 0;
  const post = (message: JsonGroup): void => { host.postMessage({ jsonrpc: '2.0', ...message }, '*'); };
  const request = (method: string, params: JsonGroup): Promise<JsonGroup> => new Promise((resolve, reject) => {
    const id = ++sent;
    waiting.set(id, { resolve, reject });
    post({ id, method, params });
  });

  // A call of a tool goes through the host to the server that gave the page. The answer is the request's answer,
  // which the binding puts in `structuredContent`, refusals too.
  const call = async (name: string, args: JsonGroup): Promise<JsonGroup> => {
    try {
      const result = await request('tools/call', { name, arguments: args });
      if (isObject(result.structuredContent)) return result.structuredContent;
      const text = Array.isArray(result.content) && isObject(result.content[0]) ? result.content[0].text : undefined;
      const said = typeof text === 'string' ? JSON.parse(text) as Json : undefined;
      return isObject(said) ? said : { sentence: typeof text === 'string' ? text : 'The host answered nothing.', code: 'broken' };
    } catch (error) {
      return { sentence: error instanceof Error ? error.message : 'The host did not pass the call on.', code: 'broken' };
    }
  };
  const readOf = (given: ReadRequest): Promise<ReadAnswer> => call('read', given as unknown as JsonGroup) as Promise<ReadAnswer>;

  const protocol: ProtocolOf<unknown> = {
    read: (_context, given) => readOf(given),
    // `act` takes every action but one whose `effect` is `destroy`, which it refuses with the code `effect`: the
    // person's press is then sent to `destroy`, where a host may ask them first, as it would ask for the model.
    async act(_context, given) {
      const args = { address: given.address, path: [...given.path], ...(given.input === undefined ? {} : { input: given.input }), ...(given.at === undefined ? {} : { at: given.at }) };
      const answer = await call('act', args);
      return (answer.code === 'effect' ? await call('destroy', args) : answer) as ActAnswer;
    },
    check: async (_context, given) => await call('check', given as unknown as JsonGroup) as CheckAnswer,
    // A watch is a read held at the server from the version last told, again and again, so that what anyone else
    // does (the model too) shows in the page.
    async watch(_context, { address }, watcher) {
      let watching = true;
      const first = await readOf({ address });
      watcher(first);
      if (!('version' in first)) return () => {};
      let version = first.version;
      void (async () => {
        while (watching) {
          const answer = await readOf({ address, since: version, wait: HELD });
          if (!watching) return;
          if (!('version' in answer)) {
            // A refusal of the host's own, such as a call it cut, is waited out; one of the app's is the scene's end.
            if ('code' in answer && answer.code === 'broken') { await new Promise(done => setTimeout(done, 2000)); continue; }
            return watcher(answer);
          }
          if (answer.version === version) continue;
          version = answer.version;
          watcher(answer);
        }
      })();
      return () => { watching = false; };
    },
  };

  let mounted: Mounted | undefined;
  let closed = false;
  let opened: (address: string) => void = () => {};
  const shown = new Promise<string>(resolve => { opened = resolve; });

  const theme = (context: unknown): void => {
    if (!isObject(context) || (context.theme !== 'light' && context.theme !== 'dark')) return;
    document.documentElement.style.colorScheme = context.theme;
    element.style.colorScheme = context.theme;
    look.textContent = `[data-kind="scene"] { color-scheme: ${context.theme}; }`;
  };
  const look = document.createElement('style');
  document.head.append(look);

  const close = (): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('message', listen);
    sizes.disconnect();
    mounted?.close();
  };

  function listen(event: MessageEvent): void {
    if (event.source !== host) return;
    const message = event.data as Message;
    if (!isObject(message) || message.jsonrpc !== '2.0') return;
    const params = isObject(message.params) ? message.params : {};
    if (message.method === undefined) {
      // An answer to a request of the page's.
      const waiter = typeof message.id === 'number' ? waiting.get(message.id) : undefined;
      if (waiter === undefined) return;
      waiting.delete(message.id as number);
      if (isObject(message.error)) waiter.reject(new Error(typeof message.error.message === 'string' ? message.error.message : 'The host refused.'));
      else waiter.resolve(isObject(message.result) ? message.result : {});
      return;
    }
    switch (message.method) {
      case 'ui/notifications/tool-input': {
        const args = isObject(params.arguments) ? params.arguments : {};
        opened(typeof args.address === 'string' ? args.address : '/');
        return;
      }
      case 'ui/notifications/host-context-changed':
        return theme(params);
      case 'ui/resource-teardown':
        close();
        if (message.id !== undefined) post({ id: message.id as Json, result: {} });
        return;
      case 'ping':
        if (message.id !== undefined) post({ id: message.id as Json, result: {} });
        return;
      default:
        if (message.id !== undefined) post({ id: message.id as Json, error: { code: -32601, message: `Method not found: ${String(message.method)}` } });
    }
  }
  window.addEventListener('message', listen);

  // The page says how tall it is as it changes, so that a host that fits its frame to the page can.
  let told = 0;
  const sizes = new ResizeObserver(() => {
    const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (height === told) return;
    told = height;
    post({ method: 'ui/notifications/size-changed', params: { width: Math.ceil(document.documentElement.getBoundingClientRect().width), height } });
  });
  sizes.observe(document.documentElement);

  const begun = await request('ui/initialize', {
    protocolVersion: APPS,
    appInfo: { name: 'libretto', version: '0.1.0' },
    appCapabilities: { availableDisplayModes: ['inline'] },
  });
  theme(begun.hostContext);
  post({ method: 'ui/notifications/initialized', params: {} });

  const address = await shown;
  const app = await libretto(protocol);
  // The page follows its hash, as every mounted page does: links and back move it on from the scene it was shown.
  location.hash = address;
  mounted = await mount(element, app, {}, options);
  if (closed) mounted.close();
  return { close };
}
