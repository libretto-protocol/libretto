/**
 * Scenes, and their endpoints over HTTP. A scene is a name and a handler: what the scene holds now, for a context the
 * app makes (who is asking, say). `toHTTP` turns scenes into endpoints, a `GET` and a `POST` for each, which the app
 * calls from its own server: who is asking, which routes are served and how a body is read stay the app's.
 *
 * An endpoint remembers nothing. A version is made from the tree's content, so an action on a version that is no
 * longer the scene's is still refused; a read is answered whole, and at once.
 */
import { actionAt, toJson, type Action, type Built, type BuiltGroup } from './build.ts';
import { check } from './check.ts';
import { fits } from './arguments.ts';
import { ifMatchHolds, problem, tagOf } from './http.ts';
import { isObject } from './json.ts';
import type { Json, JsonGroup } from './types.ts';
import { versionOf } from './version.ts';

/** What a scene's handler gives: its tree. */
export type Handler<Context> = (context: Context) => BuiltGroup | Promise<BuiltGroup>;

/** A scene: a name, which makes its address, and what it holds now. */
export class Scene<Context = unknown> {
  readonly name: string;
  readonly handler: Handler<Context>;

  constructor(name: string, handler: Handler<Context>) {
    this.name = name;
    this.handler = handler;
    if (!/^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(name)) throw new Error(`A scene's name is words of a-z, 0-9 and "-", joined by "/": ${JSON.stringify(name)} is not.`);
  }

  /** Where the scene is read and acted on. */
  get address(): string {
    return `/${this.name}`;
  }
}

export const scene = <Context>(name: string, handler: Handler<Context>): Scene<Context> => new Scene(name, handler);

/** The request as an endpoint is given it: its body, unread for a `GET`, and its headers, each name in lower case. */
export type EndpointRequest = {
  readonly body?: string;
  readonly headers?: { readonly [name: string]: string | readonly string[] | undefined };
  /** The status a read is answered with. 200 where it is not given. An action's answer has a status of its own. */
  readonly status?: number;
};

export type EndpointResponse = [status: number, headers: { readonly [name: string]: string }, body: string];

export type Endpoint<Context> = (context: Context, request?: EndpointRequest) => Promise<EndpointResponse>;

const JSON_TYPE = 'application/json';

const header = (request: EndpointRequest, name: string): string | undefined => {
  const value = request.headers?.[name];
  return Array.isArray(value) ? value.join(', ') : value as string | undefined;
};

const refused = (sentence: string, code: string): EndpointResponse => {
  const { status, headers, body } = problem({ taken: false, sentence, code });
  return [status, headers, body];
};

/** A scene's tree, built and written, with its version. */
async function build<Context>(scene: Scene<Context>, context: Context): Promise<{ tree: BuiltGroup; json: JsonGroup; version: string }> {
  const tree = await scene.handler(context);
  const json = toJson(tree) as JsonGroup;
  const problems = check(json);
  if (problems.length > 0) throw new Error(`The scene ${scene.name} built a tree that is not Libretto's: ${problems.join(' ')}`);
  return { tree, json, version: versionOf(json) };
}

const read = <Context>(scene: Scene<Context>): Endpoint<Context> => async (context, request = {}) => {
  const { json, version } = await build(scene, context);
  return [request.status ?? 200, { 'content-type': JSON_TYPE, etag: tagOf(version), 'cache-control': 'private, no-cache' }, JSON.stringify({ version, tree: json })];
};

const act = <Context>(scene: Scene<Context>): Endpoint<Context> => async (context, request = {}) => {
  let body: unknown;
  try {
    body = request.body === undefined || request.body === '' ? {} : JSON.parse(request.body);
  } catch {
    return refused('The body is not JSON.', 'invalid');
  }
  if (!isObject(body) || !Array.isArray(body.path) || body.path.length === 0 || !body.path.every(step => typeof step === 'string')) {
    return refused('The body names the action as "path", a list of strings such as ["increment"], and gives its "input" where it takes arguments.', 'invalid');
  }
  const { tree, version } = await build(scene, context);
  // The version the client acted on: an action on a scene that has changed since is refused.
  const matched = header(request, 'if-match');
  if (matched !== undefined && !ifMatchHolds(matched, version)) return refused('The scene has changed since it was read.', 'stale');
  const found: Action | undefined = actionAt(tree, body.path as string[]);
  if (found === undefined) return refused(`There is no action at ${JSON.stringify(body.path)} now.`, 'gone');
  if (found.off !== undefined) return refused(found.off, 'off');
  const input = (body.input ?? {}) as Json;
  const misfit = fits(found.input, input);
  if (misfit !== undefined) {
    const { status, headers, body: said } = problem({ taken: false, ...misfit } as JsonGroup);
    return [status, headers, said];
  }
  if (typeof found.attached !== 'function') throw new Error(`The action at ${JSON.stringify(body.path)} of ${scene.name} has nothing that does it.`);
  const value = await (found.attached as (input: JsonGroup) => Built | void | Promise<Built | void>)(input as JsonGroup);
  const now = await build(scene, context);
  const answer: JsonGroup = { taken: true, version: now.version, ...(value === undefined ? {} : { value: toJson(value) }) };
  return [200, { 'content-type': JSON_TYPE, etag: tagOf(now.version) }, JSON.stringify(answer)];
};

/** The endpoints of scenes: `GET` reads one, `POST` takes one of its actions. Keyed by method and address, such as `GET /increment`. */
export function toHTTP<Context>(scenes: readonly Scene<Context>[]): { readonly [route: string]: Endpoint<Context> } {
  const endpoints: { [route: string]: Endpoint<Context> } = {};
  for (const each of scenes) {
    if (`GET ${each.address}` in endpoints) throw new Error(`Two scenes are named ${each.name}.`);
    endpoints[`GET ${each.address}`] = read(each);
    endpoints[`POST ${each.address}`] = act(each);
  }
  return endpoints;
}
