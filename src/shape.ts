/**
 * A scene's shape, known ahead: the JSON Schema of its tree, and its actions, each by its path. It is found by running
 * the scene's handler once on an example of its context, made from the context's JSON Schema, with one row in every
 * list. So a scene has a shape when it says its context's schema, and when it keeps two rules:
 *
 * - a member is always the same kind: an action is always an action (off where it cannot be done), a group always a
 *   group, a list always a list; `null` stands for anything that is not there now;
 * - what a handler reads that changes from request to request comes in through its context.
 *
 * Every list of the example has two rows, so that what a handler works out from them is not one of their values.
 *
 * A value passed from the context as it is takes the schema the context gives it, its title and description too: each
 * leaf of the example has a value of its own (a string such as "order.items[].name#3", a number no other leaf has), so
 * a value in the tree that is one of them is known for which. Another value has its type from what it is, or the
 * words a `state(value, {title, description, format})` gives it.
 *
 * Every tree a scene builds is then held to its shape (`fitsSkeleton`): a member of another kind, or one missing, is
 * the scene breaking the first rule, and is said as an error.
 */
import { pathParamsOf, queryParamsOf, routesOf, type SceneAddress } from './addresses.ts';
import { nameOf } from './apply.ts';
import { Action, Named, Raw, State, type Built, type BuiltGroup } from './build.ts';
import type { Json, JsonGroup } from './types.ts';

/** An action as the shape knows it. `path` is its path, `null` where a row's `id` is. */
export type ActionShape = {
  readonly path: readonly (string | null)[];
  readonly title?: string;
  readonly description?: string;
  readonly input?: JsonGroup;
  readonly output?: JsonGroup | boolean;
  readonly effect?: string;
  /** Fields of a later version of the protocol, kept as the action gave them (spec 3.4). */
  readonly [field: string]: Json | readonly (string | null)[] | undefined;
};

/** A scene's shape: its tree's schema and its actions by key (`items[].remove`), or why it has none. */
export type SceneShape = SceneAddress & {
  readonly name: string;
  readonly tree?: JsonGroup;
  readonly actions?: { readonly [key: string]: ActionShape };
  readonly unknown?: string;
};

/** What each path of a tree is. A row's members are under `[]`: `items[].remove`. */
export type Kind = 'value' | 'null' | 'group' | 'list' | 'action' | 'link' | 'part';
export type Skeleton = ReadonlyMap<string, Kind>;

type Traced = Map<string, JsonGroup | null>;
const keyOf = (value: Json): string => `${typeof value}:${String(value)}`;

/**
 * An example of a schema, each leaf with a value of its own where it can be, which `traced` remembers with its schema.
 * A value two leaves share is remembered for neither.
 */
export function exampleOf(schema: JsonGroup, traced: Traced = new Map(), path = ''): Json {
  const remember = (value: Json): Json => {
    const key = keyOf(value);
    traced.set(key, traced.has(key) ? null : schema);
    return value;
  };
  if (schema.$ref !== undefined) throw new Error(`The context's schema has a $ref at ${path || 'its top'}: give the schema whole.`);
  if (schema.const !== undefined) return schema.const as Json;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return remember(schema.enum[0] as Json);
  const either = (schema.oneOf ?? schema.anyOf) as JsonGroup[] | undefined;
  if (Array.isArray(either) && either.length > 0) return exampleOf(either[0] as JsonGroup, traced, path);
  const types = Array.isArray(schema.type) ? schema.type as string[] : [schema.type as string | undefined];
  const type = types.find(each => each !== 'null') ?? types[0];
  if (type === 'object' || (type === undefined && schema.properties !== undefined)) {
    const out: { [key: string]: Json } = {};
    const properties = (schema.properties ?? {}) as { readonly [key: string]: JsonGroup };
    for (const key of Object.keys(properties)) out[key] = exampleOf(properties[key] as JsonGroup, traced, path === '' ? key : `${path}.${key}`);
    return out;
  }
  // Two rows, so that what is worked out from them, such as a sum, is not one of their own values.
  if (type === 'array') return [0, 1].map(() => exampleOf((schema.items ?? {}) as JsonGroup, traced, `${path}[]`));
  if (type === 'string') return remember(`${path === '' ? 'value' : path}#${traced.size}`);
  if (type === 'integer') return remember(1000001 + traced.size);
  if (type === 'number') return remember(1000001.5 + traced.size);
  if (type === 'boolean') return false;
  return null;
}

const inferred = (value: Json): JsonGroup =>
  value === null ? {}
  : typeof value === 'number' ? { type: Number.isInteger(value) ? 'integer' : 'number' }
  : typeof value === 'boolean' ? { type: 'boolean' }
  : typeof value === 'string' ? { type: 'string' }
  : {};

/** The schema of a value: the context's, where it came from there as it is, or its type. */
const leaf = (value: Json, traced: Traced): JsonGroup => {
  const from = value === null || typeof value === 'object' ? undefined : traced.get(keyOf(value));
  return from ?? inferred(value);
};

/** A tree's shape: the schema of the tree as it is written, and its actions. */
export function shapeOfTree(tree: BuiltGroup, traced: Traced): { tree: JsonGroup; actions: { [key: string]: ActionShape } } {
  const actions: { [key: string]: ActionShape } = {};

  const schemaOf = (node: Built | undefined, key: string, path: (string | null)[]): JsonGroup => {
    if (node instanceof State) {
      const value = node.value;
      const base = value !== null && typeof value === 'object' ? schemaOf(value, key, path) : leaf(value, traced);
      return { ...base, ...node.words };
    }
    if (node instanceof Action) {
      const shape: ActionShape = {
        path,
        ...(node.title === undefined ? {} : { title: node.title }),
        ...(node.description === undefined ? {} : { description: node.description }),
        ...(node.input === undefined ? {} : { input: node.input }),
        ...(node.output === undefined ? {} : { output: node.output }),
        ...(node.effect === undefined ? {} : { effect: node.effect }),
        ...node.more,
      };
      actions[key] = shape;
      // An action's words may change from tree to tree ("Pay 2 items"), so the schema says their type only.
      return {
        type: 'object',
        properties: {
          $: { const: 'action' },
          ...(node.title === undefined ? {} : { title: { type: 'string' } }),
          ...(node.description === undefined ? {} : { description: { type: 'string' } }),
          ...(node.input === undefined ? {} : { input: { type: 'object', description: 'The schema of its arguments.' } }),
          ...(node.effect === undefined ? {} : { effect: { type: 'string' } }),
          off: { type: 'string', description: 'Why it cannot be done now, where it cannot.' },
        },
        required: ['$'],
      };
    }
    if (node instanceof Named) {
      if (node.name === 'link') {
        return {
          type: 'object',
          properties: {
            $: { const: 'link' },
            to: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string' },
          },
          required: ['$', 'to'],
        };
      }
      // A named part may leave out any member of its own (spec section 7), so only its mark is required.
      const members = schemaOf(node.members, key, path);
      return { ...members, properties: { $: { const: node.name }, ...(members.properties as JsonGroup) }, required: ['$'] };
    }
    if (node instanceof Raw) return {};
    if (Array.isArray(node)) {
      // Rows are not all alike: what the first one holds says what a row may hold, not what each must.
      if (node.length === 0) return { type: 'array', items: {} };
      const { required: _required, ...row } = schemaOf(node[0] as Built, `${key}[]`, [...path, null]);
      return { type: 'array', items: row };
    }
    if (node !== null && typeof node === 'object') {
      const properties: { [key: string]: JsonGroup } = {};
      for (const name of Object.keys(node)) {
        const member = (node as BuiltGroup)[name];
        if (member !== undefined) properties[nameOf(name)] = schemaOf(member, key === '' ? name : `${key}.${name}`, [...path, name]);
      }
      return { type: 'object', properties, required: Object.keys(properties) };
    }
    return leaf(node as Json, traced);
  };

  return { tree: schemaOf(tree, '', []), actions };
}

/** What each path of a tree is, rows under `[]`. */
export function skeletonOf(tree: BuiltGroup): Map<string, Kind> {
  const found = new Map<string, Kind>();
  const walk = (node: Built | undefined, key: string): void => {
    if (node === undefined) return;
    const kind: Kind = node === null ? 'null'
      : node instanceof State ? (node.value === null ? 'null' : 'value')
      : node instanceof Action ? 'action'
      : node instanceof Named ? (node.name === 'link' ? 'link' : 'part')
      : node instanceof Raw ? 'value'
      : Array.isArray(node) ? 'list'
      : typeof node === 'object' ? 'group'
      : 'value';
    if (key !== '') found.set(key, kind);
    if (Array.isArray(node)) for (const item of node) walk(item as Built, `${key}[]`);
    else if (node instanceof Named && node.name !== 'link') {
      // A part keeps its own kind: its members are walked one by one, not as a group under its key.
      for (const name of Object.keys(node.members)) walk(node.members[name], `${key}.${name}`);
    } else if (kind === 'group') for (const name of Object.keys(node as BuiltGroup)) walk((node as BuiltGroup)[name], key === '' ? name : `${key}.${name}`);
  };
  walk(tree, '');
  return found;
}

/** The paths that hold a path, nearest first: `desk.lines[].own` is held by `desk.lines[]`, `desk.lines` and `desk`. */
function holders(key: string): string[] {
  const found: string[] = [];
  let rest = key;
  for (;;) {
    if (rest.endsWith('[]')) rest = rest.slice(0, -2);
    else if (rest.includes('.')) rest = rest.slice(0, rest.lastIndexOf('.'));
    else break;
    found.push(rest);
  }
  return found;
}

/**
 * Whether a path is one whose members may come and go: one in a row, since a list's rows are not all alike and the
 * example may have had none, or one in a named part, whose members the specification lets a part leave out.
 */
const loose = (key: string, kinds: ReadonlyMap<string, Kind>): boolean =>
  key.includes('[]') || holders(key).some(each => kinds.get(each) === 'part');

/**
 * Whether a tree keeps the kinds of its shape: each member of the same kind as in the shape, or `null`; each member
 * of the shape there, but in a row or a named part, or under a member that is `null`. A member in a row or a named part
 * that the shape has not seen is taken, and its kind is learned into `shape` and held from then on: a member is
 * always the same kind, whenever it is there.
 */
export function fitsSkeleton(tree: BuiltGroup, shape: Map<string, Kind>): string | undefined {
  const built = skeletonOf(tree);
  for (const [key, kind] of built) {
    const expected = shape.get(key);
    if (expected === undefined) {
      if (!loose(key, shape) && !loose(key, built)) return `${key} is not in the scene's shape.`;
      if (kind !== 'null') shape.set(key, kind);
      continue;
    }
    if (kind !== expected && kind !== 'null' && expected !== 'null') return `${key} is ${article(kind)} here, and ${article(expected)} in the scene's shape: a member is always the same kind.`;
    if (expected === 'null' && kind !== 'null') shape.set(key, kind);
  }
  for (const key of shape.keys()) {
    if (built.has(key) || loose(key, shape)) continue;
    const steps = key.split('.');
    const underNull = steps.some((_, index) => index > 0 && built.get(steps.slice(0, index).join('.')) === 'null');
    if (!underNull) return `${key} is missing here, and in the scene's shape: a member is always there, null where it has nothing.`;
  }
  return undefined;
}

const article = (kind: Kind): string => kind === 'value' ? 'a value' : kind === 'null' ? 'null' : kind === 'action' ? 'an action' : `a ${kind}`;

/** An example of an action's arguments, for a document: a plain value for each, not traced. */
const plainExample = (schema: JsonGroup): Json => {
  if (schema.default !== undefined) return schema.default as Json;
  if (schema.const !== undefined) return schema.const as Json;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0] as Json;
  const type = Array.isArray(schema.type) ? (schema.type as string[]).find(each => each !== 'null') : schema.type as string | undefined;
  if (type === 'object' || schema.properties !== undefined) {
    const out: { [key: string]: Json } = {};
    const properties = (schema.properties ?? {}) as { readonly [key: string]: JsonGroup };
    for (const key of Object.keys(properties)) out[key] = plainExample(properties[key] as JsonGroup);
    return out;
  }
  if (type === 'array') return [];
  if (type === 'string') return 'string';
  if (type === 'integer' || type === 'number') return typeof schema.minimum === 'number' ? schema.minimum : 0;
  if (type === 'boolean') return false;
  return null;
};

const PROBLEM = {
  type: 'object',
  properties: {
    sentence: { type: 'string' },
    code: { type: 'string' },
    status: { type: 'integer' },
    issues: { type: 'object', additionalProperties: { type: 'string' } },
  },
  required: ['sentence'],
};
const problemOf = (description: string): JsonGroup => ({ description, content: { 'application/problem+json': { schema: PROBLEM } } });

export type OpenAPIOptions = {
  /** The document's title and version. */
  readonly title?: string;
  readonly version?: string;
  /**
   * Where the app is mounted, such as `/libretto`, written into every path: `/libretto/increment/increment`. So the
   * document's paths can be put beside a server's own, in its own document.
   */
  readonly base?: string;
};

/**
 * The OpenAPI document of scenes' shapes (OpenAPI 3.1), as the REST binding serves them: a `GET` at the scene's
 * address and a `POST` at each action's path, with a row's `id` as a path parameter. A template with no tree shape still
 * has a `GET` with a generic tree. The document lists what it leaves out, including actions owned by another route.
 */
export function toOpenAPI(shapes: readonly SceneShape[], options: OpenAPIOptions = {}): JsonGroup {
  const info = options;
  const paths: { [path: string]: { [method: string]: JsonGroup } } = {};
  const left: string[] = shapes.filter(each => each.tree === undefined).map(each =>
    `${each.address}${pathParamsOf(each).length === 0 ? '' : ' tree and actions'} (${each.unknown})`);
  const routes = routesOf(shapes);

  for (const shape of shapes) {
    const params = pathParamsOf(shape);
    if (shape.tree === undefined && params.length === 0) continue;
    paths[shape.address] = {
      ...paths[shape.address],
      get: {
        operationId: shape.name,
        summary: `Reads ${shape.name}.`,
        ...(params.length + queryParamsOf(shape).length === 0 ? {} : { parameters: [...params, ...queryParamsOf(shape)] }),
        responses: {
          200: {
            description: 'The scene, and its version.',
            content: { 'application/json': { schema: { type: 'object', properties: { version: { type: 'string' }, tree: shape.tree ?? { type: 'object' } }, required: ['version', 'tree'] } } },
          },
          403: problemOf('This seat may not read the scene.'),
          404: problemOf('There is no such scene now.'),
        },
      },
    };
    for (const [key, action] of Object.entries(shape.actions ?? {})) {
      const under = routes.shadowOf(shape, action.path);
      if (under !== undefined) {
        left.push(`${key} of ${shape.address}, under ${under}`);
        continue;
      }
      let rows = 0;
      const ids: string[] = [];
      const steps = action.path.map(step => {
        if (step !== null) return encodeURIComponent(step);
        let name: string;
        do {
          name = ++rows === 1 ? 'id' : `id${rows}`;
        } while (params.some(param => param.name === name));
        ids.push(name);
        return `{${name}}`;
      });
      const path = `${shape.address === '/' ? '' : shape.address}/${steps.join('/')}`;
      paths[path] = {
        ...paths[path],
        post: {
          operationId: `${shape.name}.${key}`,
          summary: action.title ?? key,
          ...(action.description === undefined ? {} : { description: action.description }),
          ...(action.effect === undefined ? {} : { 'x-effect': action.effect }),
          parameters: [
            ...params,
            ...ids.map(name => ({ name, in: 'path', required: true, description: 'The row\'s id.', schema: { type: 'string' } })),
            { name: 'If-Match', in: 'header', required: false, description: 'The version acted on: a scene that has changed since is refused.', schema: { type: 'string' } },
            { name: 'Libretto-Request', in: 'header', required: false, description: '`check` says whether the action would be taken, and does nothing.', schema: { type: 'string', enum: ['act', 'check'] } },
          ],
          ...(action.input === undefined ? {} : {
            requestBody: {
              required: Array.isArray(action.input.required) && action.input.required.length > 0,
              content: { 'application/json': { schema: action.input, example: plainExample(action.input) } },
            },
          }),
          responses: {
            200: {
              description: 'Taken, or for a check, it would be.',
              content: { 'application/json': { schema: { type: 'object', properties: { taken: { type: 'boolean' }, ok: { type: 'boolean' }, version: { type: 'string' }, value: action.output === undefined || action.output === true ? {} : action.output === false ? { not: {} } : action.output } } } },
            },
            403: problemOf('This seat may not use the scene.'),
            404: problemOf('There is no such scene or action now.'),
            409: problemOf('The action is off now, and says why.'),
            412: problemOf('The scene has changed since the version acted on.'),
            422: problemOf('The arguments do not fit.'),
          },
        },
      };
    }
  }
  const base = options.base ?? '';
  const mounted = base === '' ? paths : Object.fromEntries(Object.entries(paths).map(([path, item]) => [path === '/' ? base : `${base}${path}`, item]));
  return {
    openapi: '3.1.0',
    info: {
      title: info.title ?? 'Libretto app',
      version: info.version ?? '0',
      ...(left.length === 0 ? {} : { description: `Left out: ${left.join('; ')}.` }),
    },
    paths: mounted,
  };
}
