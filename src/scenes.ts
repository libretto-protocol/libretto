/**
 * Scenes, their protocol, and the doors that need no transport. A scene is a name and a handler: what the scene holds
 * now, for a context the app makes (who is asking, say); and, where it says so, its address and the context's schema.
 *
 * - `protocolOf(scenes)` answers the protocol's requests (spec section 6) as plain calls: a read gives a scene's tree
 *   and version, an act takes one of its actions, a check says whether an act would be taken. Requests and answers are
 *   plain objects, so anything can carry them: a function call, a worker's messages, a process's input and output.
 *   It also says which scenes there are, by name and address. `libretto(scenes)` (libretto.ts) is the way in.
 * - `toHTTPEndpoints(protocol)` gives endpoints that the app's own server calls: who is asking, which routes are served
 *   and how a body is read stay the app's. An endpoint answers with the response as plain values, which the app
 *   writes, changing its status where it wants.
 * - `toMCPHandler(protocol, options)` answers the Model Context Protocol's messages, one at a time.
 *
 * Each door takes a protocol, wherever it was made, and so goes through the same checks. Nothing is remembered
 * between calls. A version is made from the tree's content, so an action on a version that is no longer the scene's
 * is still refused; a read is answered whole, and at once.
 */
import { Action, Named, Raw, State, actionAt, toJson, type Built, type BuiltGroup } from './build.ts';
import { check } from './check.ts';
import { fits } from './arguments.ts';
import { problem, tagOf, versionOfTag } from './http.ts';
import { mcp, type McpBinding, type McpOptions } from './mcp.ts';
import { isObject } from './json.ts';
import type { ActAnswer, ActRequest, CheckAnswer, CheckRequest, Issues, Json, JsonGroup, NotTaken, Path, ReadAnswer, ReadRequest } from './types.ts';
import { versionOf } from './version.ts';
import { contextFromDefaults, inputOf } from './defaults.ts';
import { exampleOf, fitsSkeleton, shapeOfTree, skeletonOf, toOpenAPI, type SceneShape, type Skeleton } from './shape.ts';

/**
 * What a handler gives: a tree as it is built (build.ts), with two short forms. A function is an action that takes no
 * arguments, `action(fn)`; a scene is a link to it, `link(scene)`.
 */
export type Tree = { readonly [key: string]: Node | undefined };
export type Node = Built | Scene<any> | ((input: any) => unknown) | readonly Node[] | Tree;

/** What a scene's handler gives: its tree, for a context. */
export type Handler<Context> = (context: Context) => Tree | Promise<Tree>;

/** What a scene says beyond its name and handler. */
export type SceneOptions = {
  /**
   * Where the scene is read and acted on: `/` and its name where it is not given. The scene named `home` is at `/`,
   * the app's root; an app with no scene of that name has nothing there.
   */
  readonly address?: string;
  /**
   * The context's JSON Schema: what the handler is given. A scene whose handler takes a context and that has no schema
   * of it has no shape known ahead.
   */
  readonly context?: JsonGroup;
  /**
   * The input schemas of actions written as functions that take arguments, by key (`increment`, `items[].rename`): such
   * a function is then the action with that input. The generator (node/generator.ts) finds them in the app's code.
   */
  readonly inputs?: { readonly [key: string]: JsonGroup };
};

const NAME = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

/** The name of the scene at the app's root. */
const HOME = 'home';

/** A scene: a name, an address, what it holds now, and the schema of what it is given. */
export class Scene<Context = any> {
  readonly name: string;
  readonly handler: Handler<Context>;
  readonly address: string;
  readonly context: JsonGroup | undefined;
  readonly inputs: { readonly [key: string]: JsonGroup };

  constructor(name: string, handler: Handler<Context>, options: SceneOptions = {}) {
    if (!NAME.test(name)) throw new Error(`A scene's name is words of a-z, 0-9 and "-", joined by "/": ${JSON.stringify(name)} is not.`);
    const address = options.address ?? (name === HOME ? '/' : `/${name}`);
    if (address !== '/' && !(address.startsWith('/') && NAME.test(address.slice(1)))) throw new Error(`A scene's address is "/" or "/" and words of a-z, 0-9 and "-", joined by "/": ${JSON.stringify(address)} is not.`);
    if (options.context !== undefined && (options.context === null || typeof options.context !== 'object' || Array.isArray(options.context))) throw new Error('A scene\'s context is a JSON Schema, an object.');
    this.name = name;
    this.handler = handler;
    this.address = address;
    this.context = options.context;
    this.inputs = options.inputs ?? {};
  }
}

/**
 * A scene. It is not generic on purpose: for a generic call TypeScript must look into the handler to know the call's
 * type, so two scenes that link to each other could not have their types inferred. Here the call's type is `Scene`
 * whatever the handler holds, and no scene needs a type written on it. An app that wants its context checked says it
 * where it gives it, as `libretto<Context>(scenes)`.
 */
export function scene(name: string, handler: Handler<any>, options: SceneOptions = {}): Scene {
  return new Scene(name, handler, options);
}

type Inputs = { readonly [key: string]: JsonGroup };

/** The input a function's defaults say (defaults.ts), read once for each text of it. */
const readInputs = new Map<string, JsonGroup | undefined>();
function read(fn: Function): JsonGroup | undefined {
  const text = Function.prototype.toString.call(fn);
  if (!readInputs.has(text)) readInputs.set(text, inputOf(fn));
  return readInputs.get(text);
}

/** An action with an input it was not given, where the scene's inputs have one for its key. */
function withInput(action: Action, input: JsonGroup): Action {
  const { title, description, output, effect, off, more } = action;
  return new Action({ title, description, input, output, effect, off, more }, action.attached);
}

/**
 * A tree with its short forms made long: each function an action, each scene a link. A function that takes arguments
 * is an action with the input the scene's inputs have for its key, rows under `[]`.
 */
function long(node: Node | undefined, key: string, inputs: Inputs): Built | undefined {
  if (typeof node === 'function') {
    const input = inputs[key] ?? (node.length > 0 ? read(node) : undefined);
    if (input !== undefined) return new Action({ input }, node);
    if (node.length > 0) throw new Error(`The function at ${key} takes arguments, and its input is not known. Give action(fn, { input }), take its arguments apart with defaults, or type them and let the generator read them.`);
    return new Action({}, node);
  }
  if (node instanceof Scene) return new Named('link', { to: node.address });
  if (node instanceof Action) {
    const fn = node.attached;
    const input = node.input !== undefined ? undefined : inputs[key] ?? (typeof fn === 'function' && fn.length > 0 ? read(fn) : undefined);
    return input === undefined ? node : withInput(node, input);
  }
  if (node === null || typeof node !== 'object' || node instanceof Raw || node instanceof State) return node as Built | undefined;
  if (Array.isArray(node)) return node.map(each => long(each, `${key}[]`, inputs) as Built);
  if (node instanceof Named) return new Named(node.name, long(node.members as Tree, key, inputs) as BuiltGroup);
  const group: { [key: string]: Built | undefined } = {};
  for (const name of Object.keys(node)) group[name] = long((node as Tree)[name], key === '' ? name : `${key}.${name}`, inputs);
  return group;
}

/** What an app's code says of a scene's types (node/generator.ts): its context's schema and its actions' inputs. */
export type SceneTypes = { readonly context?: JsonGroup; readonly inputs?: { readonly [key: string]: JsonGroup } };
/** The types of an app's scenes, by scene name. */
export type Types = { readonly [name: string]: SceneTypes };

/** Scenes with the types their code says. A scene's own schemas win over these. */
export function withTypes<Context>(scenes: readonly Scene<Context>[], types: Types): Scene<Context>[] {
  return scenes.map(each => {
    const found = types[each.name];
    if (found === undefined) return each;
    const context = each.context ?? found.context;
    return new Scene(each.name, each.handler, { address: each.address, ...(context === undefined ? {} : { context }), inputs: { ...found.inputs, ...each.inputs } });
  });
}

/** A scene as a protocol knows it: its name and its address. */
export type SceneOf = { readonly name: string; readonly address: string };

/**
 * The protocol's requests as calls: a read of a scene, an act on one of its actions, and a check of whether an act
 * would be refused, which does nothing; and the scenes there are.
 */
export interface Protocol<Context> {
  read(context: Context, request: ReadRequest): Promise<ReadAnswer>;
  act(context: Context, request: ActRequest): Promise<ActAnswer>;
  check(context: Context, request: CheckRequest): Promise<CheckAnswer>;
  readonly scenes: readonly SceneOf[];
  /** Each scene's shape, known ahead (shape.ts), or why it has none. */
  shape(): Promise<readonly SceneShape[]>;
}

/** A tree as written, which must be Libretto's. */
function written(scene: Scene<any>, tree: BuiltGroup): JsonGroup {
  const json = toJson(tree) as JsonGroup;
  const problems = check(json);
  if (problems.length > 0) throw new Error(`The scene ${scene.name} built a tree that is not Libretto's: ${problems.join(' ')}`);
  return json;
}

/** Each scene's shape, found once: by its handler run on an example of its context. */
const shapes = new WeakMap<Scene<any>, Promise<{ shape: SceneShape; skeleton?: Skeleton }>>();

function shapeOf<Context>(scene: Scene<Context>): Promise<{ shape: SceneShape; skeleton?: Skeleton }> {
  let found = shapes.get(scene);
  if (found === undefined) {
    found = (async () => {
      const { name, address } = scene;
      // A handler that takes no context needs no schema of it; one whose defaults make all of its context is run on an
      // empty one, the defaults filling it in.
      let empty = false;
      if (scene.handler.length > 0 && scene.context === undefined) {
        const defaults = contextFromDefaults(scene.handler);
        if (defaults === undefined) return { shape: { name, address, unknown: 'it says no schema of its context' } };
        if (!defaults.ok) return { shape: { name, address, unknown: `it says no schema of its context, and ${defaults.missing.join(', ')} ${defaults.missing.length === 1 ? 'has' : 'have'} no default` } };
        empty = true;
      }
      try {
        const traced = new Map<string, JsonGroup | null>();
        const example = (empty ? {} : scene.context === undefined ? undefined : exampleOf(scene.context, traced)) as Context;
        const tree = long(await scene.handler(example), '', scene.inputs) as BuiltGroup;
        written(scene, tree);
        return { shape: { name, address, ...shapeOfTree(tree, traced) }, skeleton: skeletonOf(tree) };
      } catch (error) {
        return { shape: { name, address, unknown: `its handler failed on an example of its context: ${error instanceof Error ? error.message : String(error)}` } };
      }
    })();
    shapes.set(scene, found);
  }
  return found;
}

/** A scene's tree, built and written, with its version. A scene with a shape is held to it. */
async function build<Context>(scene: Scene<Context>, context: Context): Promise<{ tree: BuiltGroup; json: JsonGroup; version: string }> {
  const tree = long(await scene.handler(context), '', scene.inputs) as BuiltGroup;
  const json = written(scene, tree);
  const { skeleton } = await shapeOf(scene);
  const problem = skeleton === undefined ? undefined : fitsSkeleton(tree, skeleton);
  if (problem !== undefined) throw new Error(`The scene ${scene.name} built a tree that does not keep its shape: ${problem}`);
  return { tree, json, version: versionOf(json) };
}

const notTaken = (sentence: string, code: string): NotTaken => ({ taken: false, sentence, code });

/** The protocol of scenes. An address that is no scene's is refused as `gone`. */
export function protocolOf<Context>(scenes: readonly Scene<Context>[]): Protocol<Context> {
  const byAddress = new Map<string, Scene<Context>>();
  for (const each of scenes) {
    if (byAddress.has(each.address)) throw new Error(`Two scenes are at ${each.address}.`);
    if (scenes.some(other => other !== each && other.name === each.name)) throw new Error(`Two scenes are named ${each.name}.`);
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
    scenes: scenes.map(({ name, address }) => ({ name, address })),

    shape: async () => Promise.all(scenes.map(async each => (await shapeOf(each)).shape)),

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

export type HTTPEndpointsOptions = {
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
};

const OPENAPI = '/.libretto/openapi.json';
const MCP = '/.libretto/mcp';
const SWAGGER_PAGE = '/.libretto/api';
const SWAGGER = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';

/** Swagger UI, loaded from a CDN by this page alone: it reads the document and calls the endpoints it lists. */
const swaggerPage = (): string => `<!doctype html>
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
fetch('${OPENAPI}').then(response => response.json()).then(spec => {
  spec.servers = [{ url: location.origin }];
  SwaggerUIBundle({ spec, dom_id: '#swagger', tryItOutEnabled: true, displayRequestDuration: true, defaultModelsExpandDepth: 0 });
});
</script>
</body>
</html>
`;

/**
 * A protocol's endpoints over HTTP: `GET` reads a scene, `POST` takes one of its actions, or checks it where the header
 * `Libretto-Request: check` says so. Keyed by method and address, such as `GET /increment`.
 */
export function toHTTPEndpoints<Context>(protocol: Protocol<Context>, options: HTTPEndpointsOptions = {}): { readonly [route: string]: Endpoint<Context> } {
  const endpoints: { [route: string]: Endpoint<Context> } = {};

  if (options.mcp !== undefined) {
    const handler = toMCPHandler(protocol, options.mcp);
    endpoints[`POST ${MCP}`] = async (context, request = {}) => {
      let message: Json;
      try {
        message = JSON.parse(request.body ?? '') as Json;
      } catch {
        return [400, { 'content-type': JSON_TYPE }, JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'The body is not JSON.' } })];
      }
      const answer = await handler.handle(context, message);
      // A notification, or an answer from the client, is taken and needs no answer.
      return answer === undefined ? [202, {}, ''] : [200, { 'content-type': JSON_TYPE }, JSON.stringify(answer)];
    };
    // Nothing is sent to a client unasked, so there is no stream to open.
    endpoints[`GET ${MCP}`] = async () => [405, { allow: 'POST' }, ''];
  }

  if (options.swagger === true) {
    endpoints[`GET ${OPENAPI}`] = async () => [200, { 'content-type': JSON_TYPE }, JSON.stringify(toOpenAPI(await protocol.shape(), options.info), null, 2)];
    endpoints[`GET ${SWAGGER_PAGE}`] = async () => [200, { 'content-type': 'text/html; charset=utf-8' }, swaggerPage()];
  }

  for (const { address } of protocol.scenes) {
    endpoints[`GET ${address}`] = async context => {
      const answer = await protocol.read(context, { address }) as ReadAnswer & JsonGroup;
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
        const checked = await protocol.check(context, { address, path: body.path as string[], ...(body.input === undefined ? {} : { input: body.input }) }) as CheckAnswer & JsonGroup;
        return checked.ok === true ? [200, { 'content-type': JSON_TYPE }, JSON.stringify(checked)] : refusal(checked);
      }
      const answer = await protocol.act(context, {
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
 * A protocol for the Model Context Protocol: its four tools, `read`, `act`, `destroy` and `check` (src/mcp.ts). The
 * handler knows no transport: `handle(context, message)` answers one message, which the caller reads from wherever the
 * model's host sends it, a process's input for one. A model reads the first scene first, unless `first` says another
 * address.
 */
export function toMCPHandler<Context>(protocol: Protocol<Context>, options: McpOptions<Context>): McpBinding<Context> {
  const first = protocol.scenes[0];
  return mcp(protocol, { ...(first === undefined ? {} : { first: first.address }), ...options });
}
