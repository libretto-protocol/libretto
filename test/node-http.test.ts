import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { serveHttp } from '../node/http.ts';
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
  const app: App<string> = () => ({ tree: { count: state.count } });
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
  } finally {
    await new Promise(resolve => { node.closeAllConnections(); node.close(resolve); });
    rmSync(dir, { recursive: true, force: true });
  }
});
