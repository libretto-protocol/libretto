import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer, type Server as NodeServer } from 'node:http';
import { handler, type HandlerOptions } from '../node/http.ts';

/** Node's own server with the handler, listening on a Unix domain socket. */
const serveHttp = <Seat>(server: Parameters<typeof handler<Seat>>[0], options: HandlerOptions<Seat> & { readonly socket: string }): Promise<NodeServer> =>
  new Promise(resolve => { const node = createServer(handler(server, options)); node.listen(options.socket, () => resolve(node)); });
import { apply, serve, type App, type Change, type JsonGroup } from '../src/index.ts';
import { handClock } from './helpers.ts';

type Event = { readonly id?: string; readonly event?: string; readonly data: JsonGroup };

/** A stream of a scene's changes over a socket, read event by event. */
function follow(socket: string, path: string, headers: { readonly [name: string]: string }): { next(): Promise<Event>; close(): void } {
  const events: Event[] = [];
  const waiting: Array<(event: Event) => void> = [];
  let buffer = '';
  const asked = request({ socketPath: socket, path, headers: { accept: 'text/event-stream', ...headers } }, response => {
    response.setEncoding('utf8');
    response.on('data', (chunk: string) => {
      buffer += chunk;
      let end = buffer.indexOf('\n\n');
      while (end >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        end = buffer.indexOf('\n\n');
        const fields = new Map<string, string>();
        for (const line of block.split('\n')) if (!line.startsWith(':')) fields.set(line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2));
        if (!fields.has('data')) continue;
        const event: Event = { ...(fields.has('id') ? { id: fields.get('id') as string } : {}), ...(fields.has('event') ? { event: fields.get('event') as string } : {}), data: JSON.parse(fields.get('data') as string) as JsonGroup };
        const taker = waiting.shift();
        if (taker === undefined) events.push(event);
        else taker(event);
      }
    });
  });
  asked.on('error', () => {});
  asked.end();
  return {
    next: () => new Promise(resolve => {
      const event = events.shift();
      if (event === undefined) waiting.push(resolve);
      else resolve(event);
    }),
    close: () => { asked.destroy(); },
  };
}

/** One plain request over a socket. */
function fetchOver(socket: string, path: string, headers: { readonly [name: string]: string }): Promise<{ status: number; body: JsonGroup }> {
  return new Promise((resolve, reject) => {
    const asked = request({ socketPath: socket, path, headers }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body: JSON.parse(text) as JsonGroup }));
    });
    asked.on('error', reject);
    asked.end();
  });
}

test('over a Unix domain socket a scene is read, and followed as a stream that a reader takes up again where it left off', async () => {
  const state = { count: 0 };
  const app: App<string> = address => address === '/old' ? { moved: '/' } : address === '/' ? { tree: { count: state.count } } : { refused: 'There is nothing there.', code: 'gone' };
  const clock = handClock();
  const server = serve(app, { after: clock.after });
  const dir = mkdtempSync(join(tmpdir(), 'libretto-'));
  const socket = join(dir, 's');
  const node = await serveHttp(server, { socket, seat: headers => headers.authorization === 'Bearer ada' ? 'ada' : undefined });
  try {
    const seat = { authorization: 'Bearer ada' };
    assert.equal((await fetchOver(socket, '/', {})).status, 401);
    const read = await fetchOver(socket, '/', seat);
    assert.equal(read.status, 200);
    assert.deepEqual(read.body.tree, { count: 0 });

    // The first event is the whole tree; each one after is a difference from the one before.
    const stream = follow(socket, '/', seat);
    const first = await stream.next();
    assert.equal(first.id, first.data.version);
    let tree = first.data.tree as JsonGroup;
    state.count = 1;
    server.changed();
    const second = await stream.next();
    assert.equal(second.data.since, first.id);
    const applied = apply(tree, second.data.changes as Change[]);
    assert.ok(applied.ok);
    tree = applied.value;
    assert.deepEqual(tree, { count: 1 });
    stream.close();

    // A reader that comes back says the last event it had, and is given only what changed since.
    state.count = 2;
    server.changed();
    const resumed = follow(socket, '/', { ...seat, 'last-event-id': second.id as string });
    const third = await resumed.next();
    assert.equal(third.data.since, second.id);
    assert.deepEqual(third.data.changes, [{ path: ['count'], set: 2 }]);
    resumed.close();

    // A scene that cannot be read is answered with its refusal's status, so a browser's own client stops reconnecting.
    const refused = await raw(socket, '/nowhere', { ...seat, accept: 'text/event-stream' });
    assert.deepEqual([refused.status, refused.type, (JSON.parse(refused.body) as JsonGroup).code], [404, 'application/problem+json', 'gone']);
    // A reader that first asks for a scene that moved is told where; one that comes back to it is told the stream is over.
    const moved = await raw(socket, '/old', { ...seat, accept: 'text/event-stream' });
    assert.deepEqual([moved.status, moved.body], [200, 'event: moved\ndata: {"moved":"/"}\n\n']);
    const returning = await raw(socket, '/old', { ...seat, accept: 'text/event-stream', 'last-event-id': second.id as string });
    assert.deepEqual([returning.status, returning.body], [204, '']);
  } finally {
    await new Promise(resolve => { node.closeAllConnections(); node.close(resolve); });
    rmSync(dir, { recursive: true, force: true });
  }
});

/** One request over a socket, its body as text. */
function raw(socket: string, path: string, headers: { readonly [name: string]: string }): Promise<{ status: number; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const asked = request({ socketPath: socket, path, headers }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, type: String(response.headers['content-type'] ?? ''), body: text }));
    });
    asked.on('error', reject);
    asked.end();
  });
}

test('a browser that asks for a page is given the face at a scene\'s address, with its own files, and nothing else of the disk', async () => {
  const app: App<string> = () => ({ tree: { count: 0 } });
  const server = serve(app);
  const dir = mkdtempSync(join(tmpdir(), 'libretto-'));
  const seat = (headers: { readonly [name: string]: string | undefined }): string | undefined => headers.authorization === 'Bearer ada' ? 'ada' : undefined;
  const node = await serveHttp(server, { socket: join(dir, 's'), seat });
  const bare = await serveHttp(server, { socket: join(dir, 'b'), seat, face: false });
  try {
    const socket = join(dir, 's');
    // The page needs no seat, since it holds nothing of the scene; the JSON at the same address still does.
    const page = await raw(socket, '/orders/42', { accept: 'text/html,application/xhtml+xml' });
    assert.equal(page.status, 200);
    assert.match(page.type, /^text\/html/);
    assert.match(page.body, /<script type="module" src="\/\.libretto\/web\/page\.ts"><\/script>/);
    const json = await raw(socket, '/', { accept: 'application/json', authorization: 'Bearer ada' });
    assert.equal(json.status, 200);
    assert.deepEqual((JSON.parse(json.body) as JsonGroup).tree, { count: 0 });

    const script = await raw(socket, '/.libretto/src/apply.ts', {});
    assert.equal(script.status, 200);
    assert.match(script.type, /^text\/javascript/);
    assert.match(script.body, /export function apply\(/);
    assert.doesNotMatch(script.body, /import type|: JsonGroup|readonly Change\[\]/);
    assert.match((await raw(socket, '/.libretto/web/face.css', {})).type, /^text\/css/);

    for (const path of ['/.libretto/../package.json', '/.libretto/src/../package.json', '/.libretto/test/helpers.ts', '/.libretto/src/nothing.ts', '/.libretto/node/http.ts']) assert.equal((await raw(socket, path, {})).status, 404, path);

    // With the face off, a browser is answered as any reader, and the face's files are not there.
    assert.equal((await raw(join(dir, 'b'), '/', { accept: 'text/html' })).status, 401);
    // The prefix is then an address like any other, answered by the app and never by a file.
    const asScene = await raw(join(dir, 'b'), '/.libretto/src/apply.ts', { authorization: 'Bearer ada' });
    assert.match(asScene.type, /^application\/json/);
    assert.deepEqual((JSON.parse(asScene.body) as JsonGroup).tree, { count: 0 });
  } finally {
    await new Promise(resolve => { node.closeAllConnections(); node.close(resolve); });
    await new Promise(resolve => { bare.closeAllConnections(); bare.close(resolve); });
    rmSync(dir, { recursive: true, force: true });
  }
});
