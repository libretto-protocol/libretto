/** Scene addresses share one grammar and precedence in the protocol and the HTTP binding. */
import { covers, fits } from './arguments.ts';
import { isObject, memberOf, wellFormed } from './json.ts';
import type { JsonGroup } from './types.ts';

export type AddressParams = { readonly [name: string]: string | number };
export type ParamSchemas = { readonly [name: string]: JsonGroup };
export type SceneAddress = { readonly address: string; readonly params?: ParamSchemas };
type Segment = string | { readonly param: string };
type Route = readonly Segment[];

const PARAM = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/;
const INTEGER = /^(?:0|-?[1-9][0-9]*)$/;
const words = (path: string): string[] => path === '/' ? [] : path.slice(1).split('/');

/** Decode after splitting so an escaped separator cannot become a second step. */
function decodedSteps(path: string): string[] | undefined {
  if (!path.startsWith('/') || /[?#]/.test(path)) return undefined;
  try {
    const steps = words(path).map(decodeURIComponent);
    return steps.every(wellFormed) ? steps : undefined;
  } catch {
    return undefined;
  }
}

export const addressSteps = (path: string): string[] | undefined => /[{}]/.test(path) ? undefined : decodedSteps(path);

function routeOf(address: string): Route {
  const steps = decodedSteps(address);
  if (steps === undefined || steps.includes('')) throw new Error(`Invalid scene address ${JSON.stringify(address)}.`);
  const names = new Set<string>();
  return words(address).map((step, index) => {
    const param = PARAM.exec(step)?.[1];
    if (param === undefined) {
      if (/[{}]/.test(step)) throw new Error(`Invalid scene address parameter in ${JSON.stringify(address)}.`);
      return steps[index] as string;
    }
    if (names.has(param)) throw new Error(`The scene address ${address} repeats the parameter ${param}.`);
    names.add(param);
    return { param };
  });
}

const paramNames = (route: Route): string[] => route.flatMap(step => typeof step === 'string' ? [] : [step.param]);

/** Templates may be listed, but only literal addresses can be used as an entry point without values. */
export const isTemplate = (address: string): boolean => words(address).some(step => PARAM.test(step));

/** Normalize the schemas declared by a library scene, giving each placeholder its own schema. */
export function schemasOf(address: string, given: ParamSchemas = {}): ParamSchemas {
  const route = routeOf(address);
  if (words(address).some(step => !PARAM.test(step) && !/^[A-Za-z0-9-]+$/.test(step))) {
    throw new Error(`Invalid scene address ${JSON.stringify(address)}. Use letters, digits and hyphens, or whole segments like "{number}".`);
  }
  if (!isObject(given)) throw new Error('Scene address parameter schemas must be an object.');
  // A name the template does not hold is a query parameter: optional, and never what chooses the scene.
  const names = [...paramNames(route), ...Object.keys(given).filter(name => !paramNames(route).includes(name))];
  for (const name of names) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`The parameter name ${JSON.stringify(name)} at ${address} is not a name.`);
  }
  return Object.fromEntries(names.map(name => {
    const schema = memberOf(given, name);
    if (schema !== undefined && (!isObject(schema) || !covers(schema) || (schema.type !== undefined && schema.type !== 'string' && schema.type !== 'integer'))) {
      throw new Error(`The schema for ${name} at ${address} must describe a string or integer with constraints Libretto can check.`);
    }
    return [name, { type: 'string', ...schema }];
  }));
}

function schemaFor(scene: SceneAddress, name: string): JsonGroup {
  const schema = scene.params === undefined ? undefined : memberOf(scene.params, name);
  return isObject(schema) ? schema : { type: 'string' };
}

const valueFits = (schema: JsonGroup, value: unknown): value is string | number => {
  if (schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) return false;
  } else if (typeof value !== 'string' || value === '' || value === '.' || value === '..'
    || /[/\\\x00-\x1f\x7f]/.test(value) || !wellFormed(value)) return false;
  return fits({ type: 'object', properties: { value: schema } }, { value }) === undefined;
};

/** The concrete address used by links and named object calls. */
export function addressOf(scene: SceneAddress, params?: AddressParams): string {
  if (params === undefined && !isTemplate(scene.address)) return scene.address;
  if (params !== undefined && !isObject(params)) throw new Error('Scene address parameters must be an object.');
  const route = routeOf(scene.address);
  const names = paramNames(route);
  const query = queryNamesOf(scene);
  for (const name of Object.keys(params ?? {})) {
    if (!names.includes(name) && !query.includes(name)) throw new Error(`The scene address ${scene.address} has no parameter named ${name}.`);
  }
  const steps = route.map(step => {
    if (typeof step === 'string') return step;
    const value = params === undefined ? undefined : memberOf(params, step.param);
    if (!valueFits(schemaFor(scene, step.param), value)) {
      throw new Error(`Give a value that fits the parameter ${step.param} of ${scene.address}.`);
    }
    return String(value);
  });
  const pairs = query.flatMap(name => {
    const value = params === undefined ? undefined : memberOf(params, name);
    if (value === undefined) return [];
    if (!valueFits(schemaFor(scene, name), value)) throw new Error(`Give a value that fits the parameter ${name} of ${scene.address}.`);
    return [`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`];
  });
  return '/' + steps.map(encodeURIComponent).join('/') + (pairs.length === 0 ? '' : '?' + pairs.join('&'));
}

/** The names of a scene's query parameters: those of its `params` that its template does not hold. */
export function queryNamesOf(scene: SceneAddress): string[] {
  const path = paramNames(routeOf(scene.address));
  return Object.keys(scene.params ?? {}).filter(name => !path.includes(name));
}

/** An address's path and its query's pairs, decoded, or undefined where it is not an address (spec 2). */
export function splitAddress(address: string): { readonly path: string; readonly query: readonly (readonly [string, string])[] } | undefined {
  const at = address.indexOf('?');
  if (at < 0) return { path: address, query: [] };
  const text = address.slice(at + 1);
  if (text.includes('#')) return undefined;
  try {
    const decode = (part: string): string => decodeURIComponent(part.replace(/\+/g, ' '));
    const query = text.split('&').filter(pair => pair !== '').map(pair => {
      const equals = pair.indexOf('=');
      return equals < 0 ? [decode(pair), ''] as const : [decode(pair.slice(0, equals)), decode(pair.slice(equals + 1))] as const;
    });
    return { path: address.slice(0, at), query };
  } catch {
    return undefined;
  }
}

/** The values of a scene's query parameters in a query, or undefined where one is not its own, repeated, or does not fit. */
export function queryParamsAt(scene: SceneAddress, query: readonly (readonly [string, string])[]): AddressParams | undefined {
  const names = queryNamesOf(scene);
  const given: { [name: string]: string | number } = {};
  for (const [name, text] of query) {
    if (!names.includes(name) || Object.prototype.hasOwnProperty.call(given, name)) return undefined;
    const schema = schemaFor(scene, name);
    const value = schema.type === 'integer' && INTEGER.test(text) ? Number(text) : text;
    if (!valueFits(schema, value)) return undefined;
    given[name] = value;
  }
  return given;
}

/** Read typed values from an already matched address. A mismatch never selects a different route. */
function paramsAt(scene: SceneAddress, route: Route, steps: readonly string[]): AddressParams | undefined {
  const given: [string, string | number][] = [];
  for (const [index, segment] of route.entries()) {
    if (typeof segment === 'string') continue;
    const step = steps[index] as string;
    const schema = schemaFor(scene, segment.param);
    const value = schema.type === 'integer' && INTEGER.test(step) ? Number(step) : step;
    if (!valueFits(schema, value)) return undefined;
    given.push([segment.param, value]);
  }
  return Object.fromEntries(given);
}

function precedence(first: Route, second: Route): number {
  if (first.length !== second.length) return second.length - first.length;
  for (const [index, segment] of first.entries()) {
    const order = Number(typeof second[index] === 'string') - Number(typeof segment === 'string');
    if (order !== 0) return order;
  }
  return 0;
}

/** The first structural match owns the path. Callers decide whether it takes the whole address or a prefix. */
export function routesOf<Scene extends SceneAddress>(scenes: readonly Scene[]) {
  const patterns = new Map<string, string>();
  const routes = scenes.map(scene => {
    const route = routeOf(scene.address);
    const key = JSON.stringify(route.map(step => typeof step === 'string' ? step : null));
    const prior = patterns.get(key);
    if (prior !== undefined) throw new Error(`Scene addresses ${prior} and ${scene.address} match the same paths.`);
    patterns.set(key, scene.address);
    return { scene, route };
  }).sort((a, b) => precedence(a.route, b.route));

  return {
    match(steps: readonly string[], whole: boolean) {
      const found = routes.find(({ route }) => (whole ? route.length === steps.length : route.length <= steps.length)
        && route.every((part, index) => typeof part === 'string' ? part === steps[index] : steps[index] !== ''));
      if (found === undefined) return undefined;
      const { scene, route } = found;
      return {
        scene,
        address: isTemplate(scene.address) ? '/' + steps.slice(0, route.length).map(encodeURIComponent).join('/') : scene.address,
        rest: steps.slice(route.length),
        params: paramsAt(scene, route, steps),
      };
    },
    /** Whether every concrete path of an action is owned by another scene. Null stands for a row ID. */
    shadowOf(scene: Scene, action: readonly (string | null)[]): string | undefined {
      const own = routes.find(each => each.scene === scene)?.route;
      if (own === undefined) return undefined;
      const full = [...own.map(step => typeof step === 'string' ? step : null), ...action];
      const route = routes.find(other => other.scene !== scene && other.route.length <= full.length
        && precedence(other.route, own) < 0
        && other.route.every((step, index) => typeof step !== 'string' || full[index] === step));
      return route?.scene.address;
    },
  };
}

/** Each template expression needs a corresponding required OpenAPI path parameter. */
export const pathParamsOf = (scene: SceneAddress) =>
  paramNames(routeOf(scene.address)).map(name => ({ name, in: 'path', required: true, schema: schemaFor(scene, name) }));

/** A scene's query parameters as OpenAPI's, each optional. */
export const queryParamsOf = (scene: SceneAddress) =>
  queryNamesOf(scene).map(name => ({ name, in: 'query', required: false, schema: schemaFor(scene, name) }));
