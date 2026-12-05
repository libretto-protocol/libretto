/**
 * Scenes, and the ways to reach them. A scene is a name and a handler: what the scene holds now, for a context the app
 * makes (who is asking, say).
 *
 * - `toCalls` answers the protocol's requests (spec section 6) as plain calls, with no transport: a read gives the
 *   scene's tree and version, an act takes one of its actions, a check says whether an act would be taken. Requests
 *   and answers are plain objects, so they can be carried by anything: a function call, a worker's messages, a
 *   process's input and output.
 * - `toHTTP` serves the same calls over HTTP, as endpoints the app calls from its own server: who is asking, which
 *   routes are served and how a body is read stay the app's. An endpoint answers with the response as plain values,
 *   which the app writes, changing its status where it wants.
 * - `toMCP` serves them to a model's host, over the Model Context Protocol.
 *
 * Nothing is remembered between calls. A version is made from the tree's content, so an action on a version that is
 * no longer the scene's is still refused; a read is answered whole, and at once.
 */
import { actionAt, toJson, type Action, type Built, type BuiltGroup } from './build.ts';
import { check } from './check.ts';
import { fits } from './arguments.ts';
import { problem, tagOf, versionOfTag } from './http.ts';
import { mcp, type McpBinding, type McpOptions } from './mcp.ts';
import { isObject } from './json.ts';
import type { ActAnswer, ActRequest, CheckAnswer, CheckRequest, Issues, Json, JsonGroup, NotTaken, Path, ReadAnswer, ReadRequest } from './types.ts';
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

/**
 * The protocol's requests as calls: a read of a scene, an act on one of its actions, and a check of whether an act
 * would be refused, which does nothing.
 */
export interface Calls<Context> {
  read(context: Context, request: ReadRequest): Promise<ReadAnswer>;
  act(context: Context, request: ActRequest): Promise<ActAnswer>;
  check(context: Context, request: CheckRequest): Promise<CheckAnswer>;
}

/** A scene's tree, built and written, with its version. */
async function build<Context>(scene: Scene<Context>, context: Context): Promise<{ tree: BuiltGroup; json: JsonGroup; version: string }> {
  const tree = await scene.handler(context);
  const json = toJson(tree) as JsonGroup;
  const problems = check(json);
  if (problems.length > 0) throw new Error(`The scene ${scene.name} built a tree that is not Libretto's: ${problems.join(' ')}`);
  return { tree, json, version: versionOf(json) };
}

const notTaken = (sentence: string, code: string): NotTaken => ({ taken: false, sentence, code });

/** The calls of scenes. An address that is no scene's is refused as `gone`. */
export function toCalls<Context>(scenes: readonly Scene<Context>[]): Calls<Context> {
  const byAddress = new Map<string, Scene<Context>>();
  for (const each of scenes) {
    if (byAddress.has(each.address)) throw new Error(`Two scenes are named ${each.name}.`);
    byAddress.set(each.address, each);
  }
  type Refusal = { sentence: string; code: string; issues?: Issues };

  /** Whether an action would be taken: the scene and the action, or why not. An act and a check judge alike. */
  const judge = async (context: Context, address: string, path: Path, given: Json | undefined, at: string | undefined): Promise<Refusal | { scene: Scene<Context>; action: Action; input: JsonGroup }> => {
    const found = byAddress.get(address);
    if (found === undefined) return gone(address);
    const { tree, version } = await build(found, context);
    // The version the client acted on: an action on a scene that has changed since is refused.
    if (at !== undefined && at !== version) return { sentence: 'The scene has changed since it was read.', code: 'stale' };
    const action: Action | undefined = actionAt(tree, path);
    if (action === undefined) return { sentence: `There is no action at ${JSON.stringify(path)} now.`, code: 'gone' };
    if (action.off !== undefined) return { sentence: action.off, code: 'off' };
    const input = given ?? {};
    const misfit = fits(action.input, input);
    if (misfit !== undefined) return misfit as Refusal;
    return { scene: found, action, input: input as JsonGroup };
  };
  const gone = (address: string): Refusal => ({ sentence: `There is no scene at ${address}.`, code: 'gone' });

  return {
    async read(context, request) {
      const found = byAddress.get(request.address);
      if (found === undefined) return gone(request.address);
      const { json, version } = await build(found, context);
      return { version, tree: json };
    },

    async act(context, request) {
      const judged = await judge(context, request.address, request.path, request.input, request.at);
      if ('sentence' in judged) return { taken: false, ...judged };
      const { scene, action, input } = judged;
      if (typeof action.attached !== 'function') throw new Error(`The action at ${JSON.stringify(request.path)} of ${scene.name} has nothing that does it.`);
      const value = await (action.attached as (input: JsonGroup) => Built | void | Promise<Built | void>)(input);
      const now = await build(scene, context);
      return { taken: true, version: now.version, ...(value === undefined ? {} : { value: toJson(value) }) };
    },

    async check(context, request) {
      const judged = await judge(context, request.address, request.path, request.input, undefined);
      return 'sentence' in judged ? { ok: false, ...judged } : { ok: true };
    },
  };
}

/** The request as an endpoint is given it: its body, unread for a `GET`, and its headers, each name in lower case. */
export type EndpointRequest = {
  readonly body?: string;
  readonly headers?: { readonly [name: string]: string | readonly string[] | undefined };
};

export type EndpointResponse = [status: number, headers: { readonly [name: string]: string }, body: string];

export type Endpoint<Context> = (context: Context, request?: EndpointRequest) => Promise<EndpointResponse>;

const JSON_TYPE = 'application/json';

const header = (request: EndpointRequest, name: string): string | undefined => {
  const value = request.headers?.[name];
  return Array.isArray(value) ? value.join(', ') : value as string | undefined;
};

/** A refusal as HTTP's problem document, its status from its code. */
const refusal = (answer: JsonGroup): EndpointResponse => {
  const { status, headers, body } = problem(answer);
  return [status, headers, body];
};

/**
 * The endpoints of scenes, over their calls: `GET` reads one, `POST` takes one of its actions. Keyed by method and
 * address, such as `GET /increment`.
 */
export function toHTTP<Context>(scenes: readonly Scene<Context>[]): { readonly [route: string]: Endpoint<Context> } {
  const calls = toCalls(scenes);
  const endpoints: { [route: string]: Endpoint<Context> } = {};

  for (const { address } of scenes) {
    endpoints[`GET ${address}`] = async context => {
      const answer = await calls.read(context, { address }) as ReadAnswer & JsonGroup;
      if (typeof answer.version !== 'string') return refusal(answer);
      return [200, { 'content-type': JSON_TYPE, etag: tagOf(answer.version), 'cache-control': 'private, no-cache' }, JSON.stringify(answer)];
    };

    endpoints[`POST ${address}`] = async (context, request = {}) => {
      let body: unknown;
      try {
        body = request.body === undefined || request.body === '' ? {} : JSON.parse(request.body);
      } catch {
        return refusal(notTaken('The body is not JSON.', 'invalid'));
      }
      if (!isObject(body) || !Array.isArray(body.path) || body.path.length === 0 || !body.path.every(step => typeof step === 'string')) {
        return refusal(notTaken('The body names the action as "path", a list of strings such as ["increment"], and gives its "input" where it takes arguments.', 'invalid'));
      }
      // `If-Match` names the version the client acted on, as an entity tag; `*` names none.
      const matched = header(request, 'if-match')?.trim();
      const at = matched === undefined || matched === '*' ? undefined : versionOfTag(matched) ?? matched;
      // A check is a POST that says so, and does nothing.
      if ((header(request, 'libretto-request') ?? '').trim().toLowerCase() === 'check') {
        const checked = await calls.check(context, { address, path: body.path as string[], ...(body.input === undefined ? {} : { input: body.input }) }) as CheckAnswer & JsonGroup;
        return checked.ok === true ? [200, { 'content-type': JSON_TYPE }, JSON.stringify(checked)] : refusal(checked);
      }
      const answer = await calls.act(context, {
        address,
        path: body.path as string[],
        ...(body.input === undefined ? {} : { input: body.input }),
        ...(at === undefined ? {} : { at }),
      }) as ActAnswer & JsonGroup;
      if (answer.taken !== true) return refusal(answer);
      return [200, { 'content-type': JSON_TYPE, etag: tagOf(answer.version as string) }, JSON.stringify(answer)];
    };
  }
  return endpoints;
}

/**
 * Scenes for the Model Context Protocol, over their calls: its four tools, `read`, `act`, `destroy` and `check`
 * (src/mcp.ts). The binding knows no transport: `handle(context, message)` answers one message, which the caller reads
 * from wherever the model's host sends it, a process's input for one. A model reads the first scene first, unless
 * `first` says another address.
 */
export function toMCP<Context>(scenes: readonly Scene<Context>[], options: McpOptions<Context>): McpBinding<Context> {
  return mcp(toCalls(scenes), { ...(scenes[0] === undefined ? {} : { first: scenes[0].address }), ...options });
}
