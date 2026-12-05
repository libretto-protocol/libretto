/**
 * The protocol over HTTP: a scene is a resource at its address, and each of its actions a resource of its own under it.
 *
 *     GET  /                           reads the scene at /
 *     POST /increment   {"step": 2}    takes the action `increment` of the scene at /
 *     GET  /orders/7                   reads the scene at /orders/7
 *     POST /orders/7/items/b7/remove   takes `items.remove` in the row b7 of that scene
 *
 * An action's path follows its scene's address, a row's step being its `id`; the body is the action's arguments
 * themselves, or nothing. The version acted on is `If-Match`, and `Libretto-Request: check` asks whether the action
 * would be taken, doing nothing. Where a path could name an action of one scene and lie under another scene's address,
 * the scene whose address is the longer wins.
 *
 * With `base`, the app is mounted under a path: `/libretto` is the scene at `/`, `/libretto/increment` its action, and
 * every path the app gives out says so.
 *
 * `toHTTPHandler(protocol)` is a function the app's own server calls with the context and the request; it answers the
 * response as plain values, which the app writes, changing its status where it wants, or `undefined` for a path that is
 * none of the app's, which the app answers itself.
 */
import { isObject } from './json.ts';
import type { McpOptions } from './mcp.ts';
import { toOpenAPI } from './shape.ts';
import { toMCPHandler, type Protocol } from './scenes.ts';
import type { ActAnswer, CheckAnswer, Json, JsonGroup, ReadAnswer } from './types.ts';

/** A request as the handler is given it. `path` may hold a query, which is not read. Header names are in lower case. */
export type HTTPRequest = {
  readonly method: string;
  readonly path: string;
  readonly body?: string;
  readonly headers?: { readonly [name: string]: string | readonly string[] | undefined };
};

export type HTTPResponse = [status: number, headers: { readonly [name: string]: string }, body: string];

/**
 * The app over HTTP: the response to a request, or undefined where its path is none of the app's. It also says the
 * paths it serves beside the scenes, where it serves them, for the server to tell where they are: Swagger UI, the
 * OpenAPI document, and MCP.
 */
export type HTTPHandler<Context> = ((context: Context, request: HTTPRequest) => Promise<HTTPResponse | undefined>) & {
  readonly swagger?: string;
  readonly openapi?: string;
  readonly mcp?: string;
  /**
   * The app's OpenAPI document, each path under the handler's base: its paths are ready to stand beside a server's own
   * in that server's document.
   */
  document(): Promise<JsonGroup>;
};

export type HTTPHandlerOptions = {
  /**
   * `true`: the scenes' OpenAPI document is served at `/.libretto/openapi.json`, made from their shapes, and Swagger UI
   * for it at `/.libretto/api`. A scene with no shape is left out of it.
   */
  readonly swagger?: boolean;
  /** The document's title and version. */
  readonly info?: { readonly title?: string; readonly version?: string };
  /**
   * The Model Context Protocol over HTTP (its Streamable HTTP transport, answering with JSON) at `/.libretto/mcp`, as
   * `toMCPHandler` with these options: a model's host reaches the app at that address, each message made with the
   * context the request is given.
   */
  readonly mcp?: McpOptions<any>;
  /**
   * Where the app is mounted, such as `/libretto`: only paths under it are the app's, the scene at `/` being at the base
   * itself. Every path the app gives out says it: a link's `to`, where a scene moved, the OpenAPI document's server and
   * Swagger UI's. A scene's address in the protocol stays as it is.
   */
  readonly base?: string;
};

const JSON_TYPE = 'application/json';
const OPENAPI = '/.libretto/openapi.json';
const SWAGGER_PAGE = '/.libretto/api';
const MCP = '/.libretto/mcp';
const SWAGGER = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';

/**
 * Swagger UI for an OpenAPI document, as a page: loaded from a CDN by this page alone, it reads the document at
 * `document` and calls the paths it lists, on this page's own server, under `base` where the document's paths do not
 * hold it. A server that serves its own document gives this page beside it.
 */
export const swaggerUI = (document: string, base = ''): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>API</title>
<link rel="stylesheet" href="${SWAGGER}/swagger-ui.css">
</head>
<body style="margin: 0">
<div id="swagger"></div>
<script src="${SWAGGER}/swagger-ui-bundle.js"></script>
<script>
fetch(${JSON.stringify(document)}).then(response => response.json()).then(spec => {
  spec.servers = [{ url: location.origin + ${JSON.stringify(base)} }];
  SwaggerUIBundle({ spec, dom_id: '#swagger', tryItOutEnabled: true, displayRequestDuration: true, defaultModelsExpandDepth: 0 });
});
</script>
</body>
</html>
`;

const header = (request: HTTPRequest, name: string): string | undefined => {
  const value = request.headers?.[name];
  return Array.isArray(value) ? value.join(', ') : value as string | undefined;
};

/** The status of a refusal, by its code. */
const STATUS: { readonly [code: string]: number } = { off: 409, invalid: 422, gone: 404, stale: 412, forbidden: 403 };

/** A refusal as HTTP's problem document, its status from its code: the protocol's answer, with the document's own members beside it. */
const refusal = (answer: JsonGroup): HTTPResponse => {
  const status = typeof answer.code === 'string' ? STATUS[answer.code] ?? 422 : 422;
  return [status, { 'content-type': 'application/problem+json' }, JSON.stringify({ ...answer, status, detail: answer.sentence as Json })];
};

/** A version as an entity tag. */
const tagOf = (version: string): string => JSON.stringify(version);

/** An entity tag back as a version. A weak tag is read as a strong one. */
function versionOfTag(tag: string | undefined): string | undefined {
  if (tag === undefined) return undefined;
  const bare = tag.trim().replace(/^W\//, '');
  if (bare.length < 2 || bare[0] !== '"' || bare[bare.length - 1] !== '"') return undefined;
  try {
    const read = JSON.parse(bare) as unknown;
    return typeof read === 'string' && read !== '' ? read : undefined;
  } catch {
    return undefined;
  }
}

/** A tree with each link's `to` as the path that reaches it. */
function linked(node: Json, at: (address: string) => string): Json {
  if (node === null || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(each => linked(each, at));
  const out: { [key: string]: Json } = {};
  const link = (node as JsonGroup).$ === 'link';
  for (const [key, value] of Object.entries(node as JsonGroup)) {
    out[key] = link && key === 'to' && typeof value === 'string' && value.startsWith('/') ? at(value) : linked(value as Json, at);
  }
  return out;
}

/** An address's steps: `/` has none, `/orders/7` has `orders` and `7`. */
const stepsOf = (address: string): string[] => address.split('/').slice(1).filter(step => step !== '');

/** A path's steps, each decoded, or undefined where one cannot be. */
const decoded = (path: string): string[] | undefined => {
  try {
    return stepsOf(path).map(decodeURIComponent);
  } catch {
    return undefined;
  }
};

/** A protocol over HTTP, as a function the app's own server calls. */
export function toHTTPHandler<Context>(protocol: Protocol<Context>, options: HTTPHandlerOptions = {}): HTTPHandler<Context> {
  const mcp = options.mcp === undefined ? undefined : toMCPHandler(protocol, options.mcp);
  const base = options.base ?? '';
  if (base !== '' && !/^(\/[^/?#]+)+$/.test(base)) throw new Error(`A base is a path such as "/libretto", with no "/" at its end: ${JSON.stringify(base)} is not.`);
  /** An address as the path that reaches it. */
  const at = (address: string): string => address === '/' ? (base === '' ? '/' : base) : `${base}${address}`;
  /** An answer with every address it gives out as a path: each link of its tree, and where a scene moved. */
  const json = (answer: JsonGroup): string => JSON.stringify(base === '' ? answer : {
    ...answer,
    ...(answer.tree === undefined ? {} : { tree: linked(answer.tree as Json, at) }),
    ...(typeof answer.moved === 'string' ? { moved: at(answer.moved) } : {}),
  });

  /** The scene a path names, and the action's path after its address: the scene whose address is the longest. */
  const sceneOf = (steps: readonly string[]): { address: string; rest: string[] } | undefined => {
    let found: { address: string; rest: string[] } | undefined;
    for (const { address } of protocol.scenes) {
      const own = stepsOf(address);
      if (own.length > steps.length || !own.every((step, index) => steps[index] === step)) continue;
      if (found === undefined || own.length > stepsOf(found.address).length) found = { address, rest: steps.slice(own.length) };
    }
    return found;
  };

  const handle = async (context: Context, request: HTTPRequest): Promise<HTTPResponse | undefined> => {
    const method = request.method.toUpperCase();
    const full = request.path.split('?')[0] as string;
    // Only what is under the base is the app's; the base itself is its root.
    if (base !== '' && full !== base && !full.startsWith(`${base}/`)) return undefined;
    const path = full.slice(base.length) === '' ? '/' : full.slice(base.length);

    if (path === MCP && mcp !== undefined) {
      // Nothing is sent to a client unasked, so there is no stream to open.
      if (method !== 'POST') return [405, { allow: 'POST' }, ''];
      let message: Json;
      try {
        message = JSON.parse(request.body ?? '') as Json;
      } catch {
        return [400, { 'content-type': JSON_TYPE }, JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'The body is not JSON.' } })];
      }
      const answer = await mcp.handle(context, message);
      // A notification, or an answer from the client, is taken and needs no answer.
      return answer === undefined ? [202, {}, ''] : [200, { 'content-type': JSON_TYPE }, JSON.stringify(answer)];
    }
    if (options.swagger === true && method === 'GET' && path === OPENAPI) {
      const document = toOpenAPI(await protocol.shape(), options.info);
      return [200, { 'content-type': JSON_TYPE }, JSON.stringify(base === '' ? document : { ...document, servers: [{ url: base }] }, null, 2)];
    }
    if (options.swagger === true && method === 'GET' && path === SWAGGER_PAGE) return [200, { 'content-type': 'text/html; charset=utf-8' }, swaggerUI(`${base}${OPENAPI}`, base)];

    const steps = decoded(path);
    if (steps === undefined) return undefined;
    const found = sceneOf(steps);
    if (found === undefined) return undefined;
    const { address, rest } = found;

    // The scene itself: read with a GET.
    if (rest.length === 0) {
      if (method !== 'GET') return [405, { allow: 'GET' }, ''];
      const answer = await protocol.read(context, { address }) as ReadAnswer & JsonGroup;
      if (typeof answer.version !== 'string') return refusal(answer);
      return [200, { 'content-type': JSON_TYPE, etag: tagOf(answer.version), 'cache-control': 'private, no-cache' }, json(answer)];
    }

    // One of its actions: taken, or checked, with a POST. Anything else under a scene's address is not the app's: a
    // server may serve its own files beside it.
    if (method !== 'POST') return undefined;
    let input: unknown;
    try {
      input = request.body === undefined || request.body.trim() === '' ? undefined : JSON.parse(request.body);
    } catch {
      return refusal({ taken: false, sentence: 'The body is not JSON.', code: 'invalid' });
    }
    if (input !== undefined && !isObject(input)) return refusal({ taken: false, sentence: 'The body is the action\'s arguments, a JSON object, or nothing.', code: 'invalid' });
    const given = input === undefined ? {} : { input: input as JsonGroup };
    if ((header(request, 'libretto-request') ?? '').trim().toLowerCase() === 'check') {
      const checked = await protocol.check(context, { address, path: rest, ...given }) as CheckAnswer & JsonGroup;
      return checked.ok === true ? [200, { 'content-type': JSON_TYPE }, JSON.stringify(checked)] : refusal(checked);
    }
    // `If-Match` names the version the client acted on, as an entity tag; `*` names none.
    const matched = header(request, 'if-match')?.trim();
    const at = matched === undefined || matched === '*' ? undefined : versionOfTag(matched) ?? matched;
    const answer = await protocol.act(context, { address, path: rest, ...given, ...(at === undefined ? {} : { at }) }) as ActAnswer & JsonGroup;
    if (answer.taken !== true) return refusal(answer);
    return [200, { 'content-type': JSON_TYPE, etag: tagOf(answer.version as string) }, json(answer)];
  };
  return Object.assign(handle, {
    document: async () => toOpenAPI(await protocol.shape(), { ...options.info, ...(base === '' ? {} : { base }) }),
    ...(options.swagger === true ? { swagger: `${base}${SWAGGER_PAGE}`, openapi: `${base}${OPENAPI}` } : {}),
    ...(mcp === undefined ? {} : { mcp: `${base}${MCP}` }),
  });
}
