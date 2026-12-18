import { show } from './highlight.ts';
import { showcaseFetch } from './runtime.ts';

type Method = 'GET' | 'POST';
type Parameter = { name: string; in: string; schema: { type: string } };
type Operation = {
  summary?: string;
  parameters?: Parameter[];
  requestBody?: { content: { 'application/json'?: { example?: unknown } } };
};
type Document = { paths: Record<string, { get?: Operation; post?: Operation }> };
type Endpoint = { path: string; method: Method; operation: Operation };

const element = <T extends HTMLElement>(id: string) => document.getElementById('rest-' + id) as T;
const form = element<HTMLFormElement>('form');
const operation = element<HTMLSelectElement>('operation');
const parameters = element('parameters');
const post = element('post');
const body = element<HTMLTextAreaElement>('body');
const check = element<HTMLInputElement>('check');
const send = element<HTMLButtonElement>('send');
const status = element('status');
const exchange = element('exchange');

function responseBody(response: Response, raw: string): string {
  if (!response.headers.get('content-type')?.includes('json')) return raw;
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function exampleFor(path: string, parameter: Parameter): string {
  if (parameter.name === 'number' && path.startsWith('/orders/')) return '42';
  if (parameter.name === 'number' && path.startsWith('/customers/')) return '7';
  if (parameter.name === 'id' && path.includes('/items/')) return 'a1';
  return '';
}

export function showRest(base: string, address: string, links?: { swagger?: string; openapi?: string }): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const documentUrl = base + '/.libretto/openapi.json';
  element<HTMLAnchorElement>('swagger').href = links?.swagger ?? base + '/.libretto/api';
  element<HTMLAnchorElement>('openapi').href = links?.openapi ?? documentUrl;
  operation.replaceChildren();
  operation.disabled = send.disabled = true;
  parameters.replaceChildren();
  exchange.hidden = post.hidden = true;
  status.textContent = 'Loading endpoints…';

  async function load(): Promise<void> {
    try {
      const response = await showcaseFetch(documentUrl, { signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const spec = await response.json() as Document;
      if (signal.aborted) return;
      const endpoints: Endpoint[] = Object.entries(spec.paths).flatMap(([path, item]) => [
        ...(item.get ? [{ path, method: 'GET' as const, operation: item.get }] : []),
        ...(item.post ? [{ path, method: 'POST' as const, operation: item.post }] : []),
      ]);
      for (const [index, endpoint] of endpoints.entries()) {
        operation.add(new Option(endpoint.method + ' ' + endpoint.path, String(index)));
      }
      if (endpoints.length === 0) {
        status.textContent = 'The app lists no endpoints.';
        return;
      }

      let inputs: HTMLInputElement[] = [];
      function pick(): void {
        const endpoint = endpoints[operation.selectedIndex]!;
        inputs = (endpoint.operation.parameters ?? []).filter(parameter => parameter.in === 'path').map(parameter => {
          const label = document.createElement('label');
          const input = document.createElement('input');
          input.name = parameter.name;
          input.required = true;
          input.spellcheck = false;
          if (parameter.schema.type === 'integer') input.inputMode = 'numeric';
          input.value = exampleFor(endpoint.path, parameter);
          label.append(parameter.name, input);
          parameters.append(label);
          return input;
        });
        post.hidden = endpoint.method !== 'POST';
        const example = endpoint.operation.requestBody?.content['application/json']?.example;
        body.value = example === undefined ? '' : JSON.stringify(example, null, 2);
        check.checked = false;
      }

      operation.disabled = send.disabled = false;
      operation.selectedIndex = Math.max(0, endpoints.findIndex(endpoint =>
        endpoint.method === 'GET' && endpoint.path.replace('{number}', '42') === address));
      operation.onchange = () => {
        parameters.replaceChildren();
        pick();
      };
      pick();
      status.textContent = '';

      form.onsubmit = async event => {
        event.preventDefault();
        if (send.disabled) return;
        const endpoint = endpoints[operation.selectedIndex]!;
        if (inputs.some(input => /^(?:\.{1,2})$|[/\\]/.test(input.value))) {
          status.textContent = 'Each path parameter must be a single URL segment.';
          return;
        }
        const path = inputs.reduce((path, input) =>
          path.replace('{' + input.name + '}', encodeURIComponent(input.value)), endpoint.path);
        const url = path === '/' ? base : base + path;
        const payload = endpoint.method === 'POST' && body.value.trim() ? body.value : undefined;
        const headers = new Headers();
        if (payload !== undefined) headers.set('Content-Type', 'application/json');
        if (endpoint.method === 'POST' && check.checked) headers.set('Libretto-Request', 'check');
        const format = (lines: string, headers: Headers, text = '') =>
          lines + Array.from(headers, ([key, value]) => '\n' + key + ': ' + value).join('')
          + (text ? '\n\n' + text : '');
        show(element('sent'), format(endpoint.method + ' ' + url, headers, payload));
        exchange.hidden = false;
        element('received').textContent = 'Waiting for the response…';
        status.textContent = '';
        send.disabled = operation.disabled = true;
        try {
          const response = await showcaseFetch(url, {
            method: endpoint.method, headers, ...(payload === undefined ? {} : { body: payload }), signal,
          });
          const text = responseBody(response, await response.text());
          if (!signal.aborted) {
            const code = [response.status, response.statusText].filter(Boolean).join(' ');
            show(element('received'), format('HTTP ' + code, response.headers, text));
            status.textContent = 'HTTP ' + code;
          }
        } catch (error) {
          if (!signal.aborted) element('received').textContent = String(error);
        } finally {
          if (!signal.aborted) send.disabled = operation.disabled = false;
        }
      };
    } catch (error) {
      if (!signal.aborted) status.textContent = 'Could not load the endpoints. ' + String(error);
    }
  }

  void load();
  return () => controller.abort();
}
