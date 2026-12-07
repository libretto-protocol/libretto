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
 * Under a path, given by the transport (`http({ path: '/libretto' })`), `/libretto` is the scene at `/`,
 * `/libretto/increment` its action, and every path the app gives out says so.
 *
 * `restHandler(protocol, options, path)` is a function a server calls with the context and the request; it
 * answers the response as plain values, which the server writes, changing its status where it wants, or `undefined`
 * for a path that is none of the app's, which the server answers itself. `app.handler(rest())` gives it, and
 * `app.serve(port, 'rest', { context })` serves it.
 */
import { addressSteps, routesOf } from './addresses.ts';
import { isObject } from './json.ts';
import { toOpenAPI } from './shape.ts';
import type { Protocol } from './scenes.ts';
import type { ActAnswer, CheckAnswer, Json, JsonGroup, ReadAnswer } from './types.ts';

/** A request as the handler is given it. `path` may hold a query, which is not read. Header names are in lower case. */
export type HTTPRequest = {
  readonly method: string;
  readonly path: string;
  readonly body?: string;
  readonly headers?: { readonly [name: string]: string | readonly string[] | undefined };
};

export type HTTPResponse = [status: number, headers: { readonly [name: string]: string }, body: string];

/** A binding over HTTP: the response to a request, or undefined where its path is none of the binding's. */
export type HTTPHandler<Context> = (context: Context, request: HTTPRequest) => Promise<HTTPResponse | undefined>;

/**
 * The HTTP binding's handler. It also says the paths it serves beside the scenes, where it serves them, for the server
 * to tell where they are: Swagger UI and the OpenAPI document.
 */
export type RestHandler<Context> = HTTPHandler<Context> & {
  readonly swagger?: string;
  readonly openapi: string;
  /**
   * The app's OpenAPI document, each path under the handler's path: its paths are ready to stand beside a server's own
   * in that server's document.
   */
  document(): Promise<JsonGroup>;
};

export type RestOptions = {
  /**
   * Serve Swagger UI at `/.libretto/api`. The document is always available at `/.libretto/openapi.json`.
   */
  readonly swagger?: boolean;
  /** The document's title and version. */
  readonly info?: { readonly title?: string; readonly version?: string };
};

const JSON_TYPE = 'application/json';
const OPENAPI = '/.libretto/openapi.json';
const SWAGGER_PAGE = '/.libretto/api';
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
fetch(${JSON.stringify(document).replace(/</g, '\\u003c')}).then(response => {
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}).then(spec => {
  spec.servers = [{ url: location.origin + ${JSON.stringify(base).replace(/</g, '\\u003c')} }];
  SwaggerUIBundle({ spec, validatorUrl: null, dom_id: '#swagger', tryItOutEnabled: true, displayRequestDuration: true, defaultModelsExpandDepth: 0 });
}).catch(error => { document.getElementById('swagger').textContent = 'Could not open the API document. ' + error.message; });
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

/** A path a binding is served under: `''` for the root, or a path such as `/libretto`, with no `/` at its end. */
export function pathOf(path: string | undefined): string {
  const given = path ?? '';
  if (given !== '' && !/^(\/[^/?#]+)+$/.test(given)) throw new Error(`A path is such as "/libretto", with no "/" at its end: ${JSON.stringify(given)} is not.`);
  return given;
}

/** A protocol over HTTP, under `path`, as a function a server calls. */
export function restHandler<Context>(protocol: Protocol<Context>, options: RestOptions, path: string): RestHandler<Context> {
  const base = pathOf(path);
  /** An address as the path that reaches it. */
  const at = (address: string): string => address === '/' ? (base === '' ? '/' : base) : `${base}${address}`;
  /** A change with every address it gives out as a path: a link's `to` it sets, and each link of the nodes it carries. */
  const changed = (change: JsonGroup): JsonGroup => {
    const path = change.path as Json[];
    const to = path[path.length - 1] === '$to' && typeof change.set === 'string' && change.set.startsWith('/');
    return {
      ...change,
      ...(change.set === undefined ? {} : { set: to ? at(change.set as string) : linked(change.set as Json, at) }),
      ...(Array.isArray(change.insert) ? { insert: change.insert.map(each => linked(each, at)) } : {}),
    };
  };
  /** An answer with every address it gives out as a path: each link of its tree or its changes, and where a scene moved. */
  const json = (answer: JsonGroup): string => JSON.stringify(base === '' ? answer : {
    ...answer,
    ...(answer.tree === undefined ? {} : { tree: linked(answer.tree as Json, at) }),
    ...(Array.isArray(answer.changes) ? { changes: (answer.changes as JsonGroup[]).map(changed) } : {}),
    ...(typeof answer.moved === 'string' ? { moved: at(answer.moved) } : {}),
  });

  const routes = routesOf(protocol.scenes);

  const handle = async (context: Context, request: HTTPRequest): Promise<HTTPResponse | undefined> => {
    const method = request.method.toUpperCase();
    const full = request.path.split('?')[0] as string;
    // Only what is under the base is the app's; the base itself is its root.
    if (base !== '' && full !== base && !full.startsWith(`${base}/`)) return undefined;
    const path = full.slice(base.length) === '' ? '/' : full.slice(base.length);

    if (method === 'GET' && path === OPENAPI) {
      const document = toOpenAPI(await protocol.shape(), options.info);
      return [200, { 'content-type': JSON_TYPE }, JSON.stringify(base === '' ? document : { ...document, servers: [{ url: base }] }, null, 2)];
    }
    if (options.swagger === true && method === 'GET' && path === SWAGGER_PAGE) return [200, { 'content-type': 'text/html; charset=utf-8' }, swaggerUI(`${base}${OPENAPI}`, base)];

    const steps = addressSteps(path);
    if (steps === undefined || steps.includes('')) return undefined;
    const found = routes.match(steps, false);
    if (found === undefined) return undefined;
    const { rest } = found;
    // The query is the scene's own (its query parameters), carried with its address.
    const query = request.path.includes('?') ? request.path.slice(request.path.indexOf('?')) : '';
    const address = found.address + query;
    // A scene itself takes GET; below it only action requests belong to the binding.
    if (rest.length > 0 && method !== 'POST') return undefined;
    if (found.params === undefined) return refusal({ sentence: `There is no scene at ${address}.`, code: 'gone' });
    if (rest.length === 0) {
      if (method !== 'GET') return [405, { allow: 'GET' }, ''];
      const answer = await protocol.read(context, { address }) as ReadAnswer & JsonGroup;
      // Another address is an answer, not a refusal, and not a redirect: the reader learns where the scene is.
      if (typeof answer.moved === 'string') return [200, { 'content-type': JSON_TYPE, 'cache-control': 'no-store' }, json(answer)];
      if (typeof answer.version !== 'string') return refusal(answer);
      return [200, { 'content-type': JSON_TYPE, etag: tagOf(answer.version), 'cache-control': 'private, no-cache' }, json(answer)];
    }

    // One of its actions: taken, or checked, with a POST. A check's refusal says `ok`, an act's `taken` (spec 6.5).
    const checking = (header(request, 'libretto-request') ?? '').trim().toLowerCase() === 'check';
    const not = checking ? { ok: false } : { taken: false };
    let input: unknown;
    try {
      input = request.body === undefined || request.body.trim() === '' ? undefined : JSON.parse(request.body);
    } catch {
      return refusal({ ...not, sentence: 'The body is not JSON.', code: 'invalid' });
    }
    if (input !== undefined && !isObject(input)) return refusal({ ...not, sentence: 'The body is the action\'s arguments, a JSON object, or nothing.', code: 'invalid' });
    const given = input === undefined ? {} : { input: input as JsonGroup };
    if (checking) {
      const checked = await protocol.check(context, { address, path: rest, ...given }) as CheckAnswer & JsonGroup;
      return checked.ok === true ? [200, { 'content-type': JSON_TYPE }, JSON.stringify(checked)] : refusal(checked);
    }
    // `If-Match` names the version the client acted on, as an entity tag; `*` names none.
    // `If-Match` as HTTP means it (RFC 9110, 13.1.1): an act is taken only where the scene is at that version now, whatever
    // a server would let through by its own judgment of `at`. The scene is read first, then acted on.
    const matched = header(request, 'if-match')?.trim();
    // A weak tag never matches under the strong comparison that `If-Match` uses.
    if (matched?.startsWith('W/')) return refusal({ taken: false, sentence: 'A weak entity tag cannot name the version acted on.', code: 'stale' });
    const at = matched === undefined || matched === '*' ? undefined : versionOfTag(matched) ?? matched;
    if (at !== undefined) {
      const now = await protocol.read(context, { address }) as ReadAnswer & JsonGroup;
      if (typeof now.version !== 'string') return refusal(now);
      if (now.version !== at) return refusal({ taken: false, sentence: 'The scene has changed since that version.', code: 'stale' });
    }
    const answer = await protocol.act(context, { address, path: rest, ...given, ...(at === undefined ? {} : { at }) }) as ActAnswer & JsonGroup;
    if (answer.taken !== true) return refusal(answer);
    return [200, { 'content-type': JSON_TYPE, ...(typeof answer.version === 'string' ? { etag: tagOf(answer.version) } : {}) }, json(answer)];
  };
  return Object.assign(handle, {
    document: async () => toOpenAPI(await protocol.shape(), { ...options.info, ...(base === '' ? {} : { base }) }),
    openapi: base + OPENAPI,
    ...(options.swagger === true ? { swagger: base + SWAGGER_PAGE } : {}),
  });
}
