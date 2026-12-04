/**
 * The plain web API made from an app's map (bindings/http.md section 8), for a program that knows nothing of
 * Libretto, and its OpenAPI document.
 *
 *     GET  /orders/42                   the scene's state in its plain form
 *     POST /orders/42/pay               an action; its arguments are the body, its value the answer
 *     POST /orders/42/items/b7/remove   an action in a row, the row's `id` in the path
 *
 * It is built on the three functions of a server, as the binding for Libretto's own readers is, and serves the same
 * addresses: a reader that knows Libretto asks for `application/vnd.libretto+json` and is answered as section 1 to 7
 * of the binding say. It knows no transport: a request and a response are plain values.
 */
import { KEPT_FOR_THE_SEAT, noneMatchFails, plainTagOf, problem, unmatched, type HttpRequest, type HttpResponse } from './http.ts';
import { matchPath, plainOf, stepsOfKey, type AppMap, type MappedAction, type MappedScene } from './map.ts';
import type { ActAnswer, Json, JsonGroup, Path, ReadAnswer, Server } from './types.ts';

/** The media type a reader that knows Libretto asks for, where an app has a map. A working name, until the protocol has its own. */
export const LIBRETTO_TYPE = 'application/vnd.libretto+json';

/** Whether a request asks for Libretto's own form. */
export const asksLibretto = (request: HttpRequest): boolean => (request.headers.accept ?? '').includes(LIBRETTO_TYPE);

const isObject = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The name of the path parameter that holds a row's `id`: the list's key and `Id`, `itemsId`. */
const rowParam = (list: string, used: Set<string>): string => {
  let name = `${list.replace(/[^A-Za-z0-9_]/g, '_')}Id`;
  while (used.has(name)) name = `${name}_`;
  used.add(name);
  return name;
};

/** An action's URL template under its scene's, and which of its parameters are rows' `id`s, in order. */
function actionRoute(template: string, key: string): { readonly route: string; readonly rows: readonly string[] } {
  const used = new Set((template.match(/\{(\w+)\}/g) ?? []).map(part => part.slice(1, -1)));
  const rows: string[] = [];
  const parts: string[] = [];
  let last = '';
  for (const step of stepsOfKey(key)) {
    if (step === null) {
      const name = rowParam(last, used);
      rows.push(name);
      parts.push(`{${name}}`);
    } else {
      last = step;
      parts.push(encodeURIComponent(step));
    }
  }
  return { route: `${template === '/' ? '' : template}/${parts.join('/')}`, rows };
}

/** An action's path in a scene's tree, from its key and the rows' `id`s, in order. */
function pathOf(key: string, ids: readonly string[]): Path {
  let row = 0;
  return stepsOfKey(key).map(step => step === null ? ids[row++] as string : step);
}

export interface PlainBinding<Seat> {
  /** One request of the plain API as one seat. */
  handle(seat: Seat, request: HttpRequest): Promise<HttpResponse>;
  /** The API's OpenAPI document. */
  readonly openapi: JsonGroup;
}

/** The plain API for a server and its app's map. */
export function plain<Seat>(server: Server<Seat>, map: AppMap, info: { readonly title?: string; readonly version?: string } = {}): PlainBinding<Seat> {
  // Every action's route, worked out once.
  const routes: Array<{ readonly template: string; readonly key: string; readonly route: string; readonly rows: readonly string[]; readonly action: MappedAction }> = [];
  for (const [template, scene] of Object.entries(map.scenes)) {
    for (const [key, action] of Object.entries(scene.actions ?? {})) routes.push({ template, key, ...actionRoute(template, key), action });
  }

  const json = (status: number, body: Json, headers: { readonly [name: string]: string } = {}): HttpResponse => ({ status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

  const get = async (seat: Seat, request: HttpRequest): Promise<HttpResponse> => {
    const path = request.target.split('?')[0] as string;
    if (!Object.keys(map.scenes).some(template => matchPath(template, path) !== undefined)) return problem({ sentence: `There is no scene at ${path}.`, code: 'gone' });
    const answer = await server.read(seat, { address: request.target }) as ReadAnswer & JsonGroup;
    if (typeof answer.moved === 'string') return { status: 303, headers: { location: answer.moved }, body: '' };
    if (isObject(answer.tree)) {
      // The plain form has a tag of its own, and is kept only for its seat, as Libretto's own form is.
      const caching = { vary: 'Accept', 'cache-control': KEPT_FOR_THE_SEAT, ...(typeof answer.version === 'string' ? { etag: plainTagOf(answer.version) } : {}) };
      if (caching.etag !== undefined && noneMatchFails(request.headers['if-none-match'], caching.etag)) return { status: 304, headers: caching, body: '' };
      return json(200, plainOf(answer.tree), caching);
    }
    return problem(answer);
  };

  const post = async (seat: Seat, request: HttpRequest): Promise<HttpResponse> => {
    const [path, query] = request.target.split('?') as [string, string | undefined];
    for (const each of routes) {
      const params = matchPath(each.route, path);
      if (params === undefined) continue;
      let body: unknown;
      try {
        body = request.body === undefined || request.body.trim() === '' ? {} : JSON.parse(request.body);
      } catch {
        return problem({ taken: false, sentence: 'The body is not JSON.', code: 'invalid' });
      }
      if (!isObject(body)) return problem({ taken: false, sentence: 'The body is a JSON object, each argument under its name.', code: 'invalid' });
      const sceneParams: { [name: string]: string } = {};
      for (const [name, value] of Object.entries(params)) if (each.rows.indexOf(name) < 0) sceneParams[name] = value;
      const address = `${each.template.replace(/\{(\w+)\}/g, (_whole, name: string) => encodeURIComponent(sceneParams[name] ?? ''))}${query === undefined ? '' : `?${query}`}`;
      // A program that read the scene may say `If-Match` with the entity tag it was given, as with any resource.
      const matched = await unmatched(server, seat, address, request.headers['if-match']);
      if (matched !== undefined && 'refused' in matched) return problem(matched.refused);
      const answer = await server.act(seat, { address, path: pathOf(each.key, each.rows.map(name => params[name] as string)), input: body }) as ActAnswer & JsonGroup;
      if (answer.taken !== true) return problem(answer);
      if (typeof answer.moved === 'string') return answer.value === undefined ? { status: 201, headers: { location: answer.moved }, body: '' } : json(201, answer.value as Json, { location: answer.moved });
      return answer.value === undefined ? { status: 204, headers: {}, body: '' } : json(200, answer.value as Json);
    }
    return problem({ sentence: `Nothing can be done at ${path}. A scene is read with GET; an action has a path of its own under its scene.`, code: 'gone' });
  };

  const handle = async (seat: Seat, request: HttpRequest): Promise<HttpResponse> => {
    const method = request.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD') {
      const response = await get(seat, request);
      return method === 'HEAD' ? { ...response, body: '' } : response;
    }
    if (method === 'POST') return post(seat, request);
    return { status: 405, headers: { 'content-type': 'application/problem+json', allow: 'GET, HEAD, POST' }, body: JSON.stringify({ sentence: 'A scene is read with GET, and an action is done with POST.', status: 405 }) };
  };

  return { handle, openapi: openapi(map, routes, info) };
}

/** The OpenAPI document of the plain API. */
function openapi(map: AppMap, routes: ReadonlyArray<{ readonly template: string; readonly key: string; readonly route: string; readonly rows: readonly string[]; readonly action: MappedAction }>, info: { readonly title?: string; readonly version?: string }): JsonGroup {
  const refusal = (description: string): Json => ({ description, content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Refusal' } } } });
  const pathParams = (template: string, scene: MappedScene | undefined): Json[] => (template.match(/\{(\w+)\}/g) ?? []).map(part => {
    const name = part.slice(1, -1);
    return { name, in: 'path', required: true, schema: scene?.params?.[name] ?? { type: 'string' } };
  });
  const operationId = (verb: string, text: string): string => `${verb}${text.replace(/\{(\w+)\}/g, 'By_$1').split(/[^A-Za-z0-9]+/).filter(part => part !== '').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('')}`;
  const paths: { [route: string]: { [verb: string]: Json } } = {};

  for (const [template, scene] of Object.entries(map.scenes)) {
    paths[template] = {
      get: {
        operationId: operationId('get', template === '/' ? 'Home' : template),
        summary: scene.title ?? `The scene at ${template}`,
        ...(scene.description === undefined ? {} : { description: scene.description }),
        parameters: [
          ...pathParams(template, scene),
          ...Object.entries(scene.query ?? {}).map(([name, schema]) => ({ name, in: 'query', required: false, schema })),
        ],
        responses: {
          200: { description: 'The scene\'s state.', content: { 'application/json': { schema: scene.state ?? { type: 'object' } } } },
          303: { description: 'The scene is at another address, which `Location` says.' },
          403: refusal('This caller may not read it.'),
          404: refusal('There is nothing at this address now.'),
        },
      },
    };
  }

  for (const each of routes) {
    const { action } = each;
    const scene = map.scenes[each.template];
    const destroy = action.effect === 'destroy';
    const required = isObject(action.input) && Array.isArray(action.input.required) && action.input.required.length > 0;
    paths[each.route] = {
      post: {
        operationId: operationId('post', `${each.template === '/' ? '' : each.template} ${each.key.replace(/\[\]/g, '')}`),
        summary: action.title ?? each.key,
        description: `${action.description ?? ''}${destroy ? ' It cannot be undone.' : ''}${action.effect === 'read' ? ' It changes nothing.' : ''}`.trim(),
        parameters: [
          ...pathParams(each.template, scene),
          ...each.rows.map(name => ({ name, in: 'path', required: true, description: 'The id of a row.', schema: { type: 'string' } })),
        ],
        ...(action.input === undefined ? {} : { requestBody: { required, content: { 'application/json': { schema: action.input } } } }),
        responses: {
          ...(action.output === undefined ? { 204: { description: 'It was done.' } } : { 200: { description: 'It was done, and this is what it gave.', content: { 'application/json': { schema: action.output } } } }),
          201: { description: 'It was done, and it took the caller to the address `Location` says.' },
          403: refusal('This caller may not do it.'),
          404: refusal('Nothing can be done here now: the scene or the row is not there.'),
          409: refusal('It cannot be done now. `sentence` says why.'),
          412: refusal('The request said `If-Match`, and the scene is no longer at that version. Nothing was done.'),
          422: refusal('The arguments do not fit. `issues` says which and why.'),
        },
        ...(action.effect === undefined ? {} : { 'x-effect': action.effect }),
      },
    };
  }

  return {
    openapi: '3.1.0',
    info: { title: info.title ?? map.title ?? 'An app', version: info.version ?? '0', ...(map.description === undefined ? {} : { description: map.description }) },
    paths,
    components: {
      schemas: {
        Refusal: {
          type: 'object',
          description: 'Why something was refused, in words a person can read (RFC 9457 with the refusal\'s own members).',
          properties: {
            sentence: { type: 'string' },
            code: { type: 'string', description: 'One word for a program: off, invalid, gone, stale, forbidden, or the app\'s own.' },
            issues: { type: 'object', additionalProperties: { type: 'string' }, description: 'By argument, why it did not fit.' },
            status: { type: 'integer' },
            detail: { type: 'string' },
          },
          required: ['sentence'],
        },
      },
    },
  };
}
