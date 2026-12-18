/**
 * In-browser showcase server for static hosting (such as GitHub Pages): mounts the same three example apps and all
 * four doors (messages, REST, MCP with its MCP App page, and server-rendered HTML) through `fetchHandler`, sharing
 * live state and an activity log across every panel in the tab.
 */
import { fetchHandler } from '../fetch/index.ts';
import { http, libretto, mcp, messages, rest, type HTTPHandler, type Scene, type Types } from '../src/index.ts';
import { httpConnection, remoteOf, type Post } from '../src/remote.ts';
import { browserHtmlHandler } from './browser-html.ts';
import type { ShowcaseHost } from './runtime.ts';

type Seat = { door: string; userName: string; seat: string };
type Entry = { door: string; address: string; action: string; taken: boolean; outcome: string };

export type AppDefinition = {
  readonly name: string;
  readonly title: string;
  readonly scenes: readonly Scene<Seat>[];
  readonly types?: Types;
};

async function showcaseHandler(definition: AppDefinition, mcpAppPage: string): Promise<HTTPHandler<Seat>> {
  const app = await libretto<Seat>(definition.scenes, definition.types ? { types: definition.types } : {});
  const base = `/showcase/${definition.name}`;
  const entries: Entry[] = [];
  const observed = await libretto<Seat>({
    ...app,
    async act(seat, request) {
      const answer = await app.act(seat, request);
      entries.unshift({
        door: seat.door,
        address: request.address,
        action: request.path.join('.'),
        taken: answer.taken,
        outcome: answer.taken ? 'Taken' : answer.sentence,
      });
      if (entries.length > 100) entries.pop();
      return answer;
    },
  });
  const handle = observed.handler(messages(), http({ path: base + '/messages' }));
  const resources = observed.handler(rest({ swagger: true, info: { title: definition.title } }), http({ path: base + '/rest' }));
  const tools = observed.handler(
    mcp<Seat>({ name: definition.name, version: '0', origins: [location.origin], page: mcpAppPage }),
    http({ path: base + '/mcp' }),
  );
  const pages = browserHtmlHandler(observed, base + '/html');

  return async (seat, request) => {
    if (request.method === 'GET' && request.path === base + '/activity') {
      return [200, { 'content-type': 'application/json', 'cache-control': 'no-store' }, JSON.stringify(entries)];
    }
    return await pages({ ...seat, door: 'Humans · Server-rendered HTML' }, request)
      ?? await resources({ ...seat, door: 'Programs · REST' }, request)
      ?? await tools({ ...seat, door: seat.door === 'Models · MCP App' ? seat.door : 'Models · MCP' }, request)
      ?? handle(seat, request);
  };
}

export function createBrowserShowcase(apps: readonly AppDefinition[], mcpAppPage: string): ShowcaseHost {
  const ready = Promise.all(apps.map(app => showcaseHandler(app, mcpAppPage))).then(handlers =>
    fetchHandler<Seat>(handlers, {
      context: request => {
        const door = request.headers?.['showcase-door'];
        return {
          door: door === 'custom-presenter' ? 'Humans · Custom React app'
            : door === 'presenter' ? 'Humans · Generated web app'
            : door === 'webmcp' ? 'Models · WebMCP' : door === 'mcp-app' ? 'Models · MCP App'
            : door === 'protocol' ? 'Programs · Protocol' : door === 'objects' ? 'Programs · Objects'
            : door === 'tui' ? 'SysAdmins · TUI' : door === 'cli' ? 'SysAdmins · CLI' : 'Messages',
          userName: 'Reader',
          seat: 'reader',
        };
      },
    }),
  );

  const handleFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const handler = await ready;
    const request = input instanceof Request
      ? input
      : new Request(new URL(typeof input === 'string' ? input : input.href, location.origin), init);
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    if (!signal) return handler(request);
    if (signal.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    return new Promise<Response>((resolve, reject) => {
      const onAbort = (): void => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      signal.addEventListener('abort', onAbort, { once: true });
      handler(request).then(
        response => { signal.removeEventListener('abort', onAbort); resolve(response); },
        error => { signal.removeEventListener('abort', onAbort); reject(error); },
      );
    });
  };

  return {
    static: true,
    fetch: handleFetch,
    async connect(name, door) {
      await ready;
      const endpoint = new URL(`/showcase/${name}/messages`, location.origin).href;
      const post: Post = async (url, init) => {
        const response = await handleFetch(url, {
          method: init.method,
          headers: init.headers,
          body: init.body,
          ...(init.signal === undefined ? {} : { signal: init.signal as AbortSignal }),
        });
        return { status: response.status, text: () => response.text() };
      };
      return libretto(await remoteOf(httpConnection(endpoint, { 'showcase-door': door }, post)));
    },
  };
}
