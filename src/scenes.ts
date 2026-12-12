/**
 * Scenes and their protocol. A scene is a name and a handler: what the scene holds
 * now, for a context the app makes (who is asking, say); and, where it says so, its address and the context's schema.
 *
 * - `protocolOf(scenes)` answers the protocol's requests (spec section 6) as plain calls: a read gives a scene's tree
 *   and version, an act takes one of its actions, a check says whether an act would be taken. Requests and answers are
 *   plain objects, so anything can carry them: a function call, a worker's messages, a process's input and output.
 *   It also says which scenes there are, by name and address. `libretto(scenes)` (libretto.ts) is the way in.
 *
 * The bindings (bindings.ts) carry it as HTTP's resources, as JSON messages, and as the Model Context Protocol.
 *
 * Each binding takes a protocol, wherever it was made, and so goes through the same checks. Nothing is remembered
 * between calls. A version is made from the tree's content, so an action on a version that is no longer the scene's
 * is still refused; a read is answered whole, or held with `wait` until the scene changes.
 */
import { addressOf, addressSteps, isTemplate, queryNamesOf, queryParamsAt, routesOf, splitAddress, schemasOf, type AddressParams, type ParamSchemas, type SceneAddress } from './addresses.ts';
import { NODE_MEMBERS, fieldsOf } from './apply.ts';
import { actionAt, link, toJson } from './build.ts';
import { Action, Named, NodeWith, Raw, type Built, type BuiltGroup } from './built.ts';
import { check } from './check.ts';
import { fits } from './arguments.ts';
import type { ActAnswer, ActRequest, Change, CheckAnswer, CheckRequest, Issues, Json, JsonGroup, Path, ReadAnswer, ReadRequest, Signal, ViewOf, Whole } from './types.ts';
import { asksView, view, viewProblem, viewed } from './view.ts';
import { versionOf } from './version.ts';
import { difference } from './difference.ts';
import { contextFromDefaults, inputOf } from './defaults.ts';
import { exampleOf, fitsSkeleton, shapeOfTree, skeletonOf, type Kind, type SceneShape } from './shape.ts';

/**
 * What a handler gives: a tree as it is built (build.ts), with two short forms. A function is an action, `action(fn)`,
 * whose input comes from the scene's `inputs`, the generator's types, or its parameter's own defaults; a scene is a
 * link to it, `link(scene)`.
 */
export type Tree = { readonly [key: string]: Node | undefined };
export type Node = Built | Scene<any> | ((input: any) => unknown) | readonly Node[] | Tree;

const REFUSAL = Symbol('libretto.scene.refusal');
type SceneRefusal = { readonly [REFUSAL]: true; readonly answer: { readonly sentence: string; readonly code: 'gone' | 'forbidden' } };

/** A scene cannot be opened with this address or context. */
export const refused = (sentence: string, code: SceneRefusal['answer']['code']): SceneRefusal =>
  ({ [REFUSAL]: true, answer: { sentence, code } });

const BUSY = Symbol('libretto.scene.busy');
type SceneBusy = { readonly [BUSY]: true; readonly tree: Tree };

/**
 * The scene's tree, while work the app knows of is under way that may change it without any seat acting: a reply that
 * is being written (spec 6.4). The answer says `busy`, and a read with `settled` waits for one that does not.
 */
export const busy = (tree: Tree): SceneBusy => ({ [BUSY]: true, tree });

/** What a handler gives for a context and the values in its address. */
export type Handler<Context, Params = any> = (context: Context, params: Params) => Tree | SceneBusy | SceneRefusal | Promise<Tree | SceneBusy | SceneRefusal>;

/** A handler's tree, out of `busy` where it is in one. */
const treeOf = (given: Tree | SceneBusy): Tree => BUSY in given ? (given as SceneBusy).tree : given as Tree;

/** What a scene says beyond its name and handler. */
export type SceneOptions = {
  /**
   * Where the scene is read and acted on: `/` and its name where it is not given. The scene named `home` is at `/`,
   * the app's root; an app with no scene of that name has nothing there.
   */
  readonly address?: string;
  /** A JSON Schema for each address parameter. A parameter without a schema is a string. */
  readonly params?: ParamSchemas;
  /** A representative address to use when describing the scene's shape. */
  readonly shapeParams?: AddressParams;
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

const NAME = /^[A-Za-z0-9-]+(\/[A-Za-z0-9-]+)*$/;

/** The name of the scene at the app's root. */
const HOME = 'home';

/** A scene: a name, an address, what it holds now, and the schema of what it is given. */
export class Scene<Context = any> {
  readonly name: string;
  readonly handler: Handler<Context>;
  readonly address: string;
  readonly params: ParamSchemas;
  readonly shapeParams: AddressParams | undefined;
  readonly context: JsonGroup | undefined;
  readonly inputs: { readonly [key: string]: JsonGroup };

  constructor(name: string, handler: Handler<Context>, options: SceneOptions = {}) {
    if (!NAME.test(name)) throw new Error(`A scene's name is words of A-Z, a-z, 0-9 and "-", joined by "/": ${JSON.stringify(name)} is not.`);
    const address = options.address ?? (name === HOME ? '/' : `/${name}`);
    if (options.context !== undefined && (options.context === null || typeof options.context !== 'object' || Array.isArray(options.context))) throw new Error('A scene\'s context is a JSON Schema, an object.');
    this.name = name;
    this.handler = handler;
    this.address = address;
    this.params = schemasOf(address, options.params);
    this.shapeParams = options.shapeParams;
    if (this.shapeParams !== undefined) addressOf(this, this.shapeParams);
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
  if (node instanceof Scene) return link(node);
  if (node instanceof Action) {
    const fn = node.attached;
    const input = node.input !== undefined ? undefined : inputs[key] ?? (typeof fn === 'function' && fn.length > 0 ? read(fn) : undefined);
    return input === undefined ? node : withInput(node, input);
  }
  if (node === null || typeof node !== 'object' || node instanceof Raw) return node as Built | undefined;
  if (Array.isArray(node)) return node.map(each => long(each, `${key}[]`, inputs) as Built);
  if (node instanceof NodeWith) return node.kind === 'value' ? node : new NodeWith(node.kind, long(node.held as Node, key, inputs) as Built, node.words);
  const under = (step: string): string => key === '' ? step : `${key}.${step}`;
  if (node instanceof Named) {
    // A part's own members that hold nodes are keyed with `$`, as the shape keys them; those that hold data stay as they are.
    const own = fieldsOf(node.name);
    const holding = (own === undefined ? undefined : NODE_MEMBERS[node.name]) ?? {};
    const members: { [key: string]: Built | undefined } = {};
    for (const name of Object.keys(node.members)) {
      const member = node.members[name] as Node | undefined;
      if (own === undefined || !own.includes(name)) members[name] = long(member, under(name), inputs);
      else if (holding[name] !== undefined) members[name] = long(member, under(`$${name}`), inputs);
      else members[name] = member as Built | undefined;
    }
    return new Named(node.name, members);
  }
  const group: { [key: string]: Built | undefined } = {};
  for (const name of Object.keys(node)) group[name] = long((node as Tree)[name], under(name), inputs);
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
    return new Scene(each.name, each.handler, {
      address: each.address,
      params: each.params,
      ...(each.shapeParams === undefined ? {} : { shapeParams: each.shapeParams }),
      ...(context === undefined ? {} : { context }),
      inputs: { ...found.inputs, ...each.inputs },
    });
  });
}

/**
 * What an action's handler is given beside its arguments: `changed()` says that the app's state changed without an
 * act, so that every watched scene is read again and its watchers told; `go(to, params)` takes the seat that acted to
 * another scene, or to an address, as a link names it, and the act answers `moved` with it (spec 6.2).
 */
export type ActionTools = {
  readonly changed: () => Promise<void>;
  readonly go: (to: string | SceneAddress, params?: AddressParams) => void;
};

/** A scene as a protocol knows it: its name and its address. */
export type SceneOf = SceneAddress & { readonly name: string };

const listed = ({ name, address, params }: Scene): SceneOf =>
  ({ name, address, ...(isTemplate(address) || queryNamesOf({ address, params }).length > 0 ? { params } : {}) });

/** What a watch is told: the scene as a read answers it, at once and each time its version moves. */
export type Watcher = (answer: ReadAnswer) => void;

/**
 * The protocol's requests as calls: a read of a scene, an act on one of its actions, and a check of whether an act
 * would be refused, which does nothing; a watch of a scene; and the scenes there are.
 */
export interface Protocol<Context> {
  /**
   * Reads a scene (spec 6.1). A read held with `wait` or `settled` is withdrawn when `signal` aborts: it is given up,
   * its time no longer kept, and rejects with the signal's reason. A protocol of one's own should honour it, or a
   * reader that stops following leaves a read held to its end.
   */
  read(context: Context, request: ReadRequest, signal?: Signal): Promise<ReadAnswer>;
  act(context: Context, request: ActRequest): Promise<ActAnswer>;
  check(context: Context, request: CheckRequest): Promise<CheckAnswer>;
  /**
   * Watches a scene, as one context: `watcher` is given the scene at once, before this resolves, and again each time
   * its version moves, until the watch is stopped with what this resolves to. A scene is read again after every action
   * taken through the protocol, before the act answers, and on `changed()`. Where the watch is kept by following the
   * scene with held reads (watched.ts), `failed` is told when a read of it fails, once until one succeeds again.
   */
  watch(context: Context, request: { readonly address: string }, watcher: Watcher, failed?: (error: unknown) => void): Promise<() => void>;
  /** Reads every watched scene again, for a change from outside the protocol: a timer, another process, a database. */
  changed(): Promise<void>;
  readonly scenes: readonly SceneOf[];
  /** Each scene's shape, known ahead (shape.ts), or why it has none. */
  shape(): Promise<readonly SceneShape[]>;
  /** Stops every watch. */
  close(): Promise<void>;
}

/** A tree as written, which must be Libretto's. */
function written(scene: Scene<any>, tree: BuiltGroup): JsonGroup {
  const json = toJson(tree) as JsonGroup;
  const problems = check(json);
  if (problems.length > 0) throw new Error(`The scene ${scene.name} built a tree that is not Libretto's: ${problems.join(' ')}`);
  return json;
}

/** Each scene's shape, found once: by its handler run on an example of its context. */
const shapes = new WeakMap<Scene<any>, Promise<{ shape: SceneShape; skeleton?: Map<string, Kind> }>>();

function shapeOf<Context>(scene: Scene<Context>): Promise<{ shape: SceneShape; skeleton?: Map<string, Kind> }> {
  let found = shapes.get(scene);
  if (found === undefined) {
    found = (async () => {
      const description = listed(scene);
      // A handler that takes no context needs no schema of it; one whose defaults make all of its context is run on an
      // empty one, the defaults filling it in.
      let empty = false;
      if (scene.handler.length > 0 && scene.context === undefined) {
        const defaults = contextFromDefaults(scene.handler);
        if (defaults === undefined) return { shape: { ...description, unknown: 'it says no schema of its context' } };
        if (!defaults.ok) return { shape: { ...description, unknown: `it says no schema of its context, and ${defaults.missing.join(', ')} ${defaults.missing.length === 1 ? 'has' : 'have'} no default` } };
        empty = true;
      }
      try {
        const traced = new Map<string, JsonGroup | null>();
        const example = (empty ? {} : scene.context === undefined ? undefined : exampleOf(scene.context, traced)) as Context;
        // A query parameter may be left out (decision 39), and is: only the address's own are made up.
        const query = queryNamesOf(scene);
        const params = scene.shapeParams ?? Object.fromEntries(
          Object.entries(scene.params).filter(([name]) => !query.includes(name)).map(([name, schema]) => [name, exampleOf(schema, new Map(), name)]),
        ) as AddressParams;
        if (scene.shapeParams === undefined && isTemplate(scene.address)) {
          try {
            addressOf(scene, params);
          } catch {
            return { shape: { ...description, unknown: 'its address needs a representative example in shapeParams' } };
          }
        }
        const given = await scene.handler(example, params);
        if (REFUSAL in given) return { shape: { ...description, unknown: 'its handler refused the example context or address parameters' } };
        const tree = long(treeOf(given), '', scene.inputs) as BuiltGroup;
        written(scene, tree);
        return { shape: { ...description, ...shapeOfTree(tree, traced) }, skeleton: skeletonOf(tree) };
      } catch (error) {
        return { shape: { ...description, unknown: `its shape could not be found from its examples: ${error instanceof Error ? error.message : String(error)}` } };
      }
    })();
    shapes.set(scene, found);
  }
  return found;
}

/** A scene's tree, built and written, with its version. A scene with a shape is held to it. */
async function build<Context>(
  scene: Scene<Context>, context: Context, params: AddressParams,
): Promise<SceneRefusal['answer'] | { tree: BuiltGroup; json: JsonGroup; version: string; busy: boolean }> {
  const given = await scene.handler(context, params);
  if (REFUSAL in given) return given.answer;
  const tree = long(treeOf(given), '', scene.inputs) as BuiltGroup;
  const json = written(scene, tree);
  const { skeleton } = await shapeOf(scene);
  const problem = skeleton === undefined ? undefined : fitsSkeleton(tree, skeleton);
  if (problem !== undefined) throw new Error(`The scene ${scene.name} built a tree that does not keep its shape: ${problem}`);
  return { tree, json, version: versionOf(json), busy: BUSY in given };
}

/** The longest a read with `wait` is held, in seconds. */
const HOLD = 60;
/** The engine's timer, where it has one. In a bare engine with none, a read is answered at once (spec 6.1 allows it). */
const timers = globalThis as { setTimeout?: (run: () => void, ms: number) => unknown; clearTimeout?: (timer: unknown) => void };

/** The changes from one tree to another, or one `set` at the empty path where the whole tree is smaller (spec 6.2). */
function changesOf(before: JsonGroup, after: JsonGroup): readonly Change[] {
  const changes = difference(before, after);
  return JSON.stringify(changes).length > JSON.stringify(after).length ? [{ path: [], set: after }] : changes;
}

/** The view a request asks for of a whole answer (spec 6.6): the answer as it is where none is asked, or why there is none. */
function viewing(answer: ReadAnswer, of: ViewOf): ReadAnswer {
  if (!asksView(of) || !('tree' in answer)) return answer;
  const made = view(answer.tree, of);
  if (!made.ok) return { sentence: made.sentence, code: 'gone' };
  return { ...answer, tree: made.value.tree, ...viewed(of, made.value) };
}

/** The part and the last rows a request asks for, and nothing else of it. */
const viewOf = (request: ViewOf): ViewOf =>
  ({ ...(request.part === undefined ? {} : { part: request.part }), ...(request.last === undefined ? {} : { last: request.last }) });

/** The protocol of scenes. An address that is no scene's is refused as `gone`. */
export function protocolOf<Context>(scenes: readonly Scene<Context>[]): Protocol<Context> {
  const routes = routesOf(scenes);
  const names = new Set<string>();
  for (const scene of scenes) {
    if (names.has(scene.name)) throw new Error(`Two scenes are named ${scene.name}.`);
    names.add(scene.name);
  }
  type Refusal = { sentence: string; code: string; issues?: Issues };

  const gone = (address: string): Refusal => ({ sentence: `There is no scene at ${address}.`, code: 'gone' });
  // The path chooses the scene; its query gives only the scene's own query parameters (decision 39).
  const sceneAt = (address: string) => {
    const split = splitAddress(address);
    const steps = split === undefined ? undefined : addressSteps(split.path);
    if (split === undefined || steps === undefined) return undefined;
    const found = routes.match(steps, true);
    const params = found?.params;
    const query = found === undefined ? undefined : queryParamsAt(found.scene, split.query);
    return found === undefined || params === undefined || query === undefined ? undefined : { scene: found.scene, params: { ...params, ...query } };
  };

  /** Whether an action would be taken: the scene and the action, or why not. An act and a check judge alike. */
  const judge = async (context: Context, address: string, path: Path, given: Json | undefined, at: string | undefined): Promise<Refusal | { scene: Scene<Context>; action: Action; input: JsonGroup; json: JsonGroup }> => {
    const found = sceneAt(address);
    if (found === undefined) return gone(address);
    const built = await build(found.scene, context, found.params);
    if ('sentence' in built) return built;
    const { tree, json, version } = built;
    // The version the client acted on: an action on a scene that has changed since is refused.
    if (at !== undefined && at !== version) return { sentence: 'The scene has changed since it was read.', code: 'stale' };
    const action: Action | undefined = actionAt(tree, path);
    if (action === undefined) return { sentence: `There is no action at ${JSON.stringify(path)} now.`, code: 'gone' };
    if (action.off !== undefined) return { sentence: action.off, code: 'off' };
    const input = given ?? {};
    const misfit = fits(action.input, input);
    if (misfit !== undefined) return misfit as Refusal;
    return { scene: found.scene, action, input: input as JsonGroup, json };
  };

  const read = async (context: Context, address: string): Promise<ReadAnswer> => {
    const found = sceneAt(address);
    if (found === undefined) return gone(address);
    const built = await build(found.scene, context, found.params);
    return 'sentence' in built ? built : { version: built.version, tree: built.json, ...(built.busy ? { busy: true } : {}) };
  };

  // The watches, each with the version it was last told. Rereads run one after another, so a watcher is never told an
  // older scene after a newer one.
  // A watch kept for a read with `settled` is told once the scene is not busy, whether or not its version moved.
  type Watch = { readonly context: Context; readonly address: string; readonly watcher: Watcher; told: string | undefined; readonly settled?: true };
  const watches = new Set<Watch>();
  let rereading: Promise<void> = Promise.resolve();
  const versionIn = (answer: ReadAnswer): string | undefined => 'version' in answer ? answer.version : undefined;
  const reread = (): Promise<void> => {
    const run = async (): Promise<void> => {
      await Promise.all([...watches].map(async each => {
        const answer = await read(each.context, each.address);
        const version = versionIn(answer);
        if (!watches.has(each) || (each.settled ? 'busy' in answer : version === each.told)) return;
        each.told = version;
        each.watcher(answer);
      }));
    };
    rereading = rereading.then(run, run);
    return rereading;
  };

  return {
    scenes: scenes.map(listed),

    shape: async () => Promise.all(scenes.map(async each => (await shapeOf(each)).shape)),

    // A read that holds the version now is told what changed since, nothing where nothing did (spec 6.1); any other is
    // answered whole. With `wait`, such a read is held until what it reads changes, its view where it asked for one
    // (6.6), or the time is up; with `settled`, while the scene is busy (6.4). Either is held at most HOLD seconds, and
    // until `signal` withdraws it.
    async read(context, request, signal) {
      const { since } = request;
      const problem = viewProblem(request);
      if (problem !== undefined) return { sentence: problem, code: 'invalid' };
      const of = viewOf(request);
      const first = viewing(await read(context, request.address), of);
      // The view at `since`, where the scene is still there: what a difference is made from.
      const base = since !== undefined && versionIn(first) === since && 'tree' in first ? first as Whole : undefined;
      let answer = first;
      const settled = request.settled === true && 'busy' in first;
      const seconds = timers.setTimeout === undefined ? 0 : Math.min(request.wait ?? (settled ? HOLD : 0), HOLD);
      // With `settled`, a scene that is not busy is answered at once, whether or not anything changed (6.1).
      if (seconds > 0 && (settled || (request.settled !== true && base !== undefined))) {
        answer = await new Promise<ReadAnswer>((resolve, reject) => {
          let latest = first;
          const watcher = (given: ReadAnswer): void => {
            latest = viewing(given, of);
            // The scene moved and its view did not: the read is held on.
            if (!settled && base !== undefined && 'tree' in latest && JSON.stringify(latest.tree) === JSON.stringify(base.tree)) return;
            done();
          };
          const watch: Watch = { context, address: request.address, told: versionIn(first), watcher, ...(settled ? { settled: true } : {}) };
          const timer = timers.setTimeout!(() => done(), seconds * 1000);
          const end = (): void => {
            timers.clearTimeout?.(timer);
            watches.delete(watch);
            signal?.removeEventListener('abort', withdrawn);
          };
          const done = (): void => {
            end();
            resolve(latest);
          };
          const withdrawn = (): void => {
            end();
            reject(signal?.reason);
          };
          if (signal?.aborted) return withdrawn();
          signal?.addEventListener('abort', withdrawn);
          watches.add(watch);
        });
      }
      if (base === undefined || !('tree' in answer)) return answer;
      const now = answer as Whole;
      return {
        version: now.version, since: base.version, changes: changesOf(base.tree, now.tree),
        ...(now.part === undefined ? {} : { part: now.part }), ...(now.cut === undefined ? {} : { cut: now.cut }),
        ...(now.busy ? { busy: true } : {}),
      };
    },

    async watch(context, request, watcher) {
      const answer = await read(context, request.address);
      // A scene that is not there is told so once, and not watched.
      if (versionIn(answer) === undefined) {
        watcher(answer);
        return () => {};
      }
      const watch: Watch = { context, address: request.address, watcher, told: versionIn(answer) };
      watches.add(watch);
      watcher(answer);
      return () => { watches.delete(watch); };
    },

    changed: reread,

    close: async () => { watches.clear(); },

    async act(context, request) {
      const problem = viewProblem(request);
      if (problem !== undefined) return { taken: false, sentence: problem, code: 'invalid' };
      const of = viewOf(request);
      const judged = await judge(context, request.address, request.path, request.input, request.at);
      if ('sentence' in judged) return { taken: false, ...judged };
      const { scene, action, input, json } = judged;
      // Where the act gave `at` and a view, the changes it is answered are between two views (spec 6.6), so the view it
      // acted on must be there.
      const before = request.at === undefined ? undefined : viewing({ version: request.at, tree: json }, of);
      if (before !== undefined && !('tree' in before)) return { taken: false, ...(before as { sentence: string; code: string }) };
      if (typeof action.attached !== 'function') throw new Error(`The action at ${JSON.stringify(request.path)} of ${scene.name} has nothing that does it.`);
      // Beside its arguments, an action is given `changed`, for what it goes on changing after it answers: a reply that
      // a timer writes word by word reads every watched scene again as each word is written. And `go`, for where it
      // takes the seat: the last address it was given.
      let moved: string | undefined;
      const go = (to: string | SceneAddress, params?: AddressParams): void => {
        if (typeof to === 'string' && params !== undefined) throw new Error('Give a scene to go with address parameters.');
        moved = typeof to === 'string' ? to : addressOf(to, params);
      };
      const value = await (action.attached as (input: JsonGroup, tools: ActionTools) => Built | void | Promise<Built | void>)(input, { changed: reread, go });
      const whole = await read(context, request.address);
      const now = viewing(whole, of);
      await reread();
      // Where the act gave `at`, the answer brings the seat from it to the version now (spec 6.2); where what it viewed
      // is no longer there, or the seat was taken elsewhere, it reads again.
      const changes = moved !== undefined || before === undefined || !('tree' in before) || !('tree' in now) ? undefined : changesOf(before.tree, now.tree);
      return {
        taken: true,
        // Where the seat can no longer read the scene, as after an action that deletes it, the answer has no version.
        ...('version' in whole ? { version: whole.version } : {}),
        ...(value === undefined ? {} : { value: toJson(value) }),
        ...(moved === undefined ? {} : { moved }),
        ...(changes === undefined ? {} : { since: request.at, changes }),
        ...(changes === undefined || !('tree' in now) ? {} : viewed(of, { tree: now.tree, cut: (now as Whole).cut ?? [] })),
        ...('busy' in whole ? { busy: true } : {}),
      };
    },

    async check(context, request) {
      const judged = await judge(context, request.address, request.path, request.input, undefined);
      return 'sentence' in judged ? { ok: false, ...judged } : { ok: true };
    },
  };
}
