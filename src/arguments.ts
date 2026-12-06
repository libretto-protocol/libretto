/**
 * Checking an action's arguments against its `input` (spec 6.2), in plain code: nothing is compiled, and no code is
 * made while it runs.
 *
 * It checks the schemas of the list in spec 3.4 and what follows from them at no cost: `type`, `properties`,
 * `required`, `additionalProperties`, `minLength`, `maxLength`, the formats `date`, `date-time`, `email` and `uri`,
 * `minimum`, `maximum`, `enum`, `const`, `oneOf` and `anyOf` of choices given by `const`, and `items`, `uniqueItems`, `minItems`
 * and `maxItems`. It is not a JSON Schema validator. `covers` says whether a schema uses nothing else, and for one
 * that does, a caller gives a validator of its own.
 *
 * No part of the library runs this unasked. A server that checks arguments with its own schemas leaves it out.
 */
import { entriesOf, isList, isObject, jsonValueKey, memberOf, namesOf, same } from './json.ts';
import type { Issues, Json, JsonGroup, Refusal } from './types.ts';

/** A validator a caller gives for schemas this file does not cover: a sentence for each argument that did not fit, or nothing where all fit. An issue under the empty name is about the arguments as a whole, and goes in the sentence only (spec 6.3). */
export type Validator = (schema: JsonGroup, input: JsonGroup) => Issues | undefined;

const TYPES: readonly string[] = ['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'];
const FORMATS: readonly string[] = ['date', 'date-time', 'email', 'uri'];
/** Keywords that say something about a value and ask nothing of it. */
const NOTES: readonly string[] = ['title', 'description', 'default', 'examples', 'deprecated', 'readOnly', 'writeOnly', '$comment', '$schema', '$id'];

const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** A choice given by its value, with words for it: `{"const": …, "title": …}`. */
function isChoice(schema: Json): boolean {
  if (!isObject(schema) || memberOf(schema, 'const') === undefined) return false;
  for (const name of namesOf(schema)) if (name !== 'const' && name !== 'title' && name !== 'description') return false;
  return true;
}

/** Whether this file checks everything a schema asks. */
export function covers(schema: Json): boolean {
  if (typeof schema === 'boolean') return true;
  if (!isObject(schema)) return false;
  for (const [name, value] of entriesOf(schema)) {
    switch (name) {
      case 'type':
        if (!(isList(value) ? value : [value]).every(type => typeof type === 'string' && TYPES.indexOf(type) >= 0)) return false;
        break;
      case 'properties':
        if (!isObject(value) || !entriesOf(value).every(([, property]) => covers(property))) return false;
        break;
      case 'required':
        if (!isList(value) || !value.every(item => typeof item === 'string')) return false;
        break;
      case 'additionalProperties': case 'items':
        if (!covers(value)) return false;
        break;
      case 'uniqueItems':
        if (typeof value !== 'boolean') return false;
        break;
      case 'minLength': case 'maxLength': case 'minItems': case 'maxItems':
        if (!count(value)) return false;
        break;
      case 'minimum': case 'maximum':
        if (typeof value !== 'number') return false;
        break;
      case 'format':
        if (typeof value !== 'string' || FORMATS.indexOf(value) < 0) return false;
        break;
      case 'enum':
        if (!isList(value)) return false;
        break;
      case 'const':
        break;
      case 'oneOf': case 'anyOf':
        if (!isList(value) || !value.every(isChoice)) return false;
        break;
      default:
        if (NOTES.indexOf(name) < 0) return false;
    }
  }
  return true;
}

function isType(type: Json, value: Json): boolean {
  switch (type) {
    case 'string': return typeof value === 'string';
    case 'number': return typeof value === 'number';
    case 'integer': return typeof value === 'number' && Number.isInteger(value);
    case 'boolean': return typeof value === 'boolean';
    case 'array': return isList(value);
    case 'object': return isObject(value);
    case 'null': return value === null;
    default: return false;
  }
}

const WORDS: { readonly [type: string]: string } = { string: 'text', number: 'a number', integer: 'a whole number', boolean: 'true or false', array: 'a list', object: 'an object', null: 'null' };

/** The length of a text as JSON Schema counts it: in characters, a surrogate pair being one. */
function lengthOf(text: string): number {
  let length = 0;
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit < 0xdc00 || unit > 0xdfff) length++;
  }
  return length;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))$/;

function isDate(text: string): boolean {
  const found = DATE.exec(text);
  if (found === null) return false;
  const year = Number(found[1]);
  const month = Number(found[2]);
  const day = Number(found[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = month === 2 ? (leap ? 29 : 28) : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
  return day <= days;
}

function isDateTime(text: string): boolean {
  const found = DATE_TIME.exec(text);
  if (found === null || !isDate(found[1] as string)) return false;
  if (Number(found[2]) > 23 || Number(found[3]) > 59 || Number(found[4]) > 60) return false;
  return found[5] === undefined || (Number(found[5]) <= 23 && Number(found[6]) <= 59);
}

function formatProblem(format: Json, text: string): string | undefined {
  switch (format) {
    case 'date': return isDate(text) ? undefined : 'This must be a date, written like 2026-12-04.';
    case 'date-time': return isDateTime(text) ? undefined : 'This must be a date and a time, written like 2026-12-04T09:30:00Z.';
    case 'email': return /^[^\s@]+@[^\s@]+$/.test(text) ? undefined : 'This must be an email address.';
    case 'uri': return /^[A-Za-z][A-Za-z0-9+.-]*:\S*$/.test(text) ? undefined : 'This must be an address that starts with its scheme, such as https:.';
    default: return undefined;
  }
}

const equalChoice = (a: Json, b: Json): boolean => same(a, b) || (typeof a === 'object' && typeof b === 'object' && jsonValueKey(a) === jsonValueKey(b));

const listed = (values: readonly Json[]): string => values.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join(', ');

/** Why a value does not fit a schema, as a sentence, or undefined where it fits. */
function problem(schema: Json, value: Json): string | undefined {
  if (schema === true) return undefined;
  if (schema === false || !isObject(schema)) return 'Nothing is allowed here.';
  const type = memberOf(schema, 'type');
  if (type !== undefined) {
    const types = isList(type) ? type : [type];
    if (!types.some(each => isType(each, value))) return `This must be ${types.map(each => WORDS[each as string] ?? String(each)).join(' or ')}.`;
  }
  const fixed = memberOf(schema, 'const');
  if (fixed !== undefined && !equalChoice(fixed, value)) return `This must be ${listed([fixed])}.`;
  const choices = memberOf(schema, 'enum');
  if (isList(choices) && !choices.some(choice => equalChoice(choice, value))) return `This must be one of: ${listed(choices)}.`;
  for (const keyword of ['oneOf', 'anyOf']) {
    const options = memberOf(schema, keyword);
    if (!isList(options)) continue;
    const values = options.map(option => memberOf(option as JsonGroup, 'const') as Json);
    const matches = values.filter(each => equalChoice(each, value)).length;
    if (keyword === 'oneOf' ? matches !== 1 : matches < 1) return `This must be one of: ${listed(values)}.`;
  }
  if (typeof value === 'string') {
    const least = memberOf(schema, 'minLength');
    const most = memberOf(schema, 'maxLength');
    const length = least === undefined && most === undefined ? 0 : lengthOf(value);
    if (typeof least === 'number' && length < least) return least === 1 ? 'This must not be empty.' : `This must have at least ${least} characters.`;
    if (typeof most === 'number' && length > most) return `This must have at most ${most} characters.`;
    const format = memberOf(schema, 'format');
    if (format !== undefined) return formatProblem(format, value);
    return undefined;
  }
  if (typeof value === 'number') {
    const least = memberOf(schema, 'minimum');
    const most = memberOf(schema, 'maximum');
    if (typeof least === 'number' && value < least) return `This must be at least ${least}.`;
    if (typeof most === 'number' && value > most) return `This must be at most ${most}.`;
    return undefined;
  }
  if (isList(value)) {
    const least = memberOf(schema, 'minItems');
    const most = memberOf(schema, 'maxItems');
    if (typeof least === 'number' && value.length < least) return `This must have at least ${least} ${least === 1 ? 'item' : 'items'}.`;
    if (typeof most === 'number' && value.length > most) return `This must have at most ${most} ${most === 1 ? 'item' : 'items'}.`;
    if (memberOf(schema, 'uniqueItems') === true) {
      const seen = new Set<string>();
      for (const item of value) {
        const key = jsonValueKey(item);
        if (seen.has(key)) return 'Each item must be different.';
        seen.add(key);
      }
    }
    const items = memberOf(schema, 'items');
    if (items !== undefined) {
      for (let index = 0; index < value.length; index++) {
        const found = problem(items, value[index] as Json);
        if (found !== undefined) return `Item ${index + 1}: ${found}`;
      }
    }
    return undefined;
  }
  if (isObject(value)) {
    const issues = members(schema, value);
    const names = Object.keys(issues);
    return names.length === 0 ? undefined : `${names[0]}: ${issues[names[0] as string]}`;
  }
  return undefined;
}

/** What does not fit among an object's members, by member: `properties`, `required` and `additionalProperties`. */
function members(schema: JsonGroup, value: JsonGroup): { [name: string]: string } {
  const issues: { [name: string]: string } = {};
  const say = (name: string, sentence: string): void => { Object.defineProperty(issues, name, { value: sentence, writable: true, enumerable: true, configurable: true }); };
  const properties = memberOf(schema, 'properties');
  const required = memberOf(schema, 'required');
  if (isList(required)) for (const name of required) if (typeof name === 'string' && memberOf(value, name) === undefined) say(name, 'This is needed.');
  const others = memberOf(schema, 'additionalProperties');
  for (const [name, member] of entriesOf(value)) {
    const property = isObject(properties) ? memberOf(properties, name) : undefined;
    const found = property !== undefined ? problem(property, member) : others === undefined ? undefined : others === false ? 'This is not an argument of the action.' : problem(others, member);
    if (found !== undefined) say(name, found);
  }
  return issues;
}

/**
 * Whether arguments fit an action's `input`, as a refusal with the code `invalid` and its issues by argument, or
 * undefined where they fit. Arguments that are left out are taken as an empty object, so a check with arguments
 * missing names them (spec 6.5). An action with no `input` takes no arguments, and any argument given to it does not
 * fit.
 *
 * It throws where the schema asks something this file does not check and no validator was given: a server that
 * cannot check an action's arguments must not take them.
 */
export function fits(schema: JsonGroup | undefined, input: Json | undefined, validate?: Validator): Refusal | undefined {
  const given = input === undefined ? {} : input;
  if (!isObject(given)) return { sentence: 'The arguments must be given as an object, each argument under its name.', code: 'invalid' };
  let issues: Issues | undefined;
  if (schema === undefined) {
    const none: { [name: string]: string } = {};
    for (const name of namesOf(given)) Object.defineProperty(none, name, { value: 'This action takes no arguments.', writable: true, enumerable: true, configurable: true });
    issues = none;
  } else if (covers(schema)) {
    const whole = problem({ ...Object.fromEntries(entriesOf(schema)), properties: {}, required: [], additionalProperties: true }, given);
    if (whole !== undefined) return { sentence: `The arguments do not fit. ${whole}`, code: 'invalid' };
    issues = members(schema, given);
  } else if (validate !== undefined) issues = validate(schema, given);
  else throw new Error('This action\'s `input` asks more than the library checks. Give a validator, or check the arguments yourself.');
  const names = issues === undefined ? [] : Object.keys(issues);
  if (issues === undefined || names.length === 0) return undefined;
  const sentence = `The arguments do not fit. ${names.map(name => name === '' ? issues[name] : `${name}: ${issues[name]}`).join(' ')}`;
  const named = Object.fromEntries(Object.entries(issues).filter(([name]) => name !== ''));
  return { sentence, code: 'invalid', ...(Object.keys(named).length === 0 ? {} : { issues: named }) };
}
