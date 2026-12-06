import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { swaggerUI, type HTTPHandler, type HTTPResponse } from '../src/resources.ts';
import { httpServerOf } from './http-server.ts';
import { formatJson, paint } from './terminal-format.ts';
import type { Transport } from './target.ts';

type Endpoint = Exclude<Transport, { kind: 'stdio' }>;
type Request = (method: string, path: string, headers: Record<string, string>, body: string) => Promise<HTTPResponse>;

const usage = 'Enter GET /path or POST /path, then optional headers.\n' +
  'A blank line ends headers. For POST, enter a JSON body and finish\n' +
  'with another blank line. Paths start at the REST mount. :quit exits.';

/** Speak ordinary HTTP to one mount, including mounts on Unix sockets. */
function requester(endpoint: Endpoint, defaults: Record<string, string>): Request {
  const url = endpoint.kind === 'http' ? new URL(endpoint.url) : undefined;
  if (url?.search || url?.hash || /[?#]/.test(endpoint.kind === 'socket' ? endpoint.path : '')) {
    throw new Error('Give the REST mount without a query or fragment.');
  }
  const base = (endpoint.kind === 'socket' ? endpoint.path : url!.pathname).replace(/\/$/, '');
  return async (method, path, headers, body) => {
    if (!path.startsWith('/') || /[\\#\s]/.test(path) || path.startsWith('//') ||
      path.split('?')[0]!.split('/').some(step => ['.', '..'].includes(decodeURIComponent(step)))) {
      throw new Error('Use a path inside the REST mount.');
    }
    const target = base + (path === '/' && base ? '' : path);
    const send = url?.protocol === 'https:' ? httpsRequest : httpRequest;
    return new Promise((resolve, reject) => {
      const req = send({
        ...(endpoint.kind === 'socket' ? { socketPath: endpoint.socket }
          : { hostname: url!.hostname.replace(/^\[|\]$/g, ''), port: url!.port || undefined }),
        method, path: target, headers: { ...defaults, ...headers },
      }, res => {
        void Array.fromAsync(res.setEncoding('utf8')).then(parts => {
          const fields = Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v ?? '']));
          resolve([res.statusCode ?? 502, fields, parts.join('')]);
        }, reject);
      });
      req.once('error', reject);
      req.end(body || undefined);
    });
  };
}

function responseBody(body: string): string {
  if (!process.stdout.isTTY || !body.trim()) return body;
  try {
    JSON.parse(body);
  } catch {
    return body;
  }
  return formatJson(body);
}

async function shell(request: Request, endpoint: string): Promise<void> {
  const tty = !!process.stdin.isTTY && !!process.stdout.isTTY;
  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: tty });
  let method = '', path = '', body = false;
  let headers: Record<string, string> = Object.create(null);
  let content: string[] = [];
  const clear = () => { method = ''; path = ''; headers = Object.create(null); content = []; body = false; };
  const send = async () => {
    if (!method) return;
    try {
      const [status, fields, text] = await request(method, path, headers, content.join('\n'));
      const statusLine = paint(status >= 400 ? 31 : status >= 300 ? 33 : 32, 'HTTP ' + status);
      const headerLines = Object.entries(fields).map(([name, value]) => paint(36, name) + ': ' + value);
      process.stdout.write([statusLine, ...headerLines, '', responseBody(text), ''].join('\n'));
    } catch (error) { process.stderr.write(String(error) + '\n'); }
    clear();
  };
  if (tty) process.stderr.write(usage + '\n');
  const prompt = () => { if (tty) { lines.setPrompt(method ? '... ' : 'http> '); lines.prompt(); } };
  prompt();
  try {
    for await (const line of lines) {
      if (line === ':quit') { clear(); break; }
      if (line === ':help') process.stderr.write(usage + '\n');
      else if (!method) {
        if (!line.trim()) { prompt(); continue; }
        const match = /^(GET|POST)\s+(\S+)(?:\s+HTTP\/1\.[01])?$/i.exec(line);
        if (match) {
          method = match[1]!.toUpperCase();
          path = match[2]!;
          const mount = endpoint.replace(/\/$/, '');
          if (path === mount || path.startsWith(mount + '/')) path = path.slice(mount.length) || '/';
        } else process.stderr.write('Start a request with GET or POST and a path.\n');
      } else if (line === '') {
        if (method === 'POST' && !body) body = true;
        else await send();
      } else if (body) content.push(line);
      else {
        const split = line.indexOf(':');
        if (split <= 0) { clear(); process.stderr.write('Write each header as Name: value. Request discarded.\n'); }
        else headers[line.slice(0, split).trim().toLowerCase()] = line.slice(split + 1).trim();
      }
      prompt();
    }
    if (!process.stdin.isTTY && (method === 'GET' || body)) await send();
  } finally { lines.close(); }
}

/** A private loopback URL lets Swagger use the same mount and credentials as the shell. */
export async function engageRest(
  target: Endpoint | HTTPHandler<void>, headers: Record<string, string>, limit: number,
): Promise<void> {
  const base = '/' + randomUUID();
  const remote = typeof target === 'function' ? undefined : requester(target, headers);
  let origin = '';
  const handle: HTTPHandler<void> = async (_, req) => {
    if (req.headers?.host !== origin.slice('http://'.length) || (req.headers.origin && req.headers.origin !== origin)) return [403, {}, 'Forbidden'];
    if (req.path !== base && !req.path.startsWith(base + '/')) return undefined;
    const path = req.path.slice(base.length) || '/';
    if (path === '/.libretto/api' && req.method === 'GET') {
      return [200, { 'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'no-referrer' }, swaggerUI(base + '/.libretto/openapi.json', base)];
    }
    if (req.method !== 'GET' && req.method !== 'POST') return [405, { allow: 'GET, POST' }, ''];
    if (typeof target === 'function') return target(undefined, { ...req, path, headers: { ...req.headers, ...headers } });
    const forwarded: Record<string, string> = {};
    for (const key of ['content-type', 'if-match', 'libretto-request']) {
      const value = req.headers[key];
      if (typeof value === 'string') forwarded[key] = value;
    }
    const [status, fields, body] = await remote!(req.method, path, forwarded, req.body ?? '');
    return [status, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff', ...(fields.etag && { etag: fields.etag }) }, body];
  };
  const server = httpServerOf(() => [handle], () => undefined, limit);
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No HTTP port for the REST shell.');
    origin = 'http://127.0.0.1:' + address.port;
    const local = origin + base;
    const endpoint = typeof target === 'function' ? local : target.url;
    process.stderr.write('REST endpoint: ' + endpoint + '\nSwagger UI: ' + local + '/.libretto/api\n');
    await shell(remote ?? requester({ kind: 'http', url: local }, {}), endpoint);
  } finally {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
}
