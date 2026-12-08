/**
 * The built form's own kinds of node: what the builders of build.ts make and `toJson` writes. Not an entry of the
 * package: an app makes them with the builders, and code that walks a built tree has their types from `/build`.
 */
import { FIELDS, MARK } from './apply.ts';
import { fieldProblem } from './json.ts';
import type { Json, JsonGroup } from './types.ts';

/** An action's fields (spec 3.5). */
export interface ActionFields {
  /** Its words as a face shows them, for example on a button. */
  readonly title?: string | undefined;
  /** What the action does, as one sentence in the app's words. */
  readonly description?: string | undefined;
  /** The action's arguments: a JSON Schema whose top level is an object schema. Carried as it is. */
  readonly input?: JsonGroup | undefined;
  /** What the action returns when it is taken: a JSON Schema. Carried as it is. */
  readonly output?: JsonGroup | boolean | undefined;
  /** `read`: the action changes nothing. `destroy`: what it does cannot be undone. */
  readonly effect?: string | undefined;
  /** Why the action cannot be done now, as a sentence. */
  readonly off?: string | undefined;
  /** Fields this version of the protocol does not know, kept as they are (spec 3.5). */
  readonly more?: { readonly [field: string]: Json } | undefined;
}

/** Something a seat can do (spec 3.5), with whatever a server attached to it. */
export class Action<Attached = unknown> {
  readonly title: string | undefined;
  readonly description: string | undefined;
  readonly input: JsonGroup | undefined;
  readonly output: JsonGroup | boolean | undefined;
  readonly effect: string | undefined;
  readonly off: string | undefined;
  readonly more: { readonly [field: string]: Json } | undefined;
  /** The server's own, never written: what runs the action, for one. */
  readonly attached: Attached | undefined;

  constructor(fields: ActionFields = {}, attached?: Attached) {
    for (const field of FIELDS) {
      const value = (fields as { readonly [field: string]: unknown })[field];
      const problem = value === undefined ? undefined : fieldProblem(field, value);
      if (problem !== undefined) throw new Error(problem);
    }
    if (fields.more !== undefined) for (const field of Object.keys(fields.more)) if (FIELDS.indexOf(field) >= 0 || field === MARK) throw new Error(`\`${field}\` is not a field to give under \`more\`.`);
    // A reader keeps an `effect` of a later version (spec 3.5); a writer of this version says one of these two.
    if (fields.effect !== undefined && fields.effect !== 'read' && fields.effect !== 'destroy') throw new Error('An action\'s `effect` is "read" or "destroy".');
    this.title = fields.title;
    this.description = fields.description;
    this.input = fields.input;
    this.output = fields.output;
    this.effect = fields.effect;
    this.off = fields.off;
    this.more = fields.more;
    this.attached = attached;
  }
}

/** A named part (spec 3.6): a node with a name that says what it is. */
export class Named {
  readonly name: string;
  readonly members: BuiltGroup;

  constructor(name: string, members: BuiltGroup) {
    if (['action', 'value', 'group', 'list'].includes(name)) throw new Error(`A named part cannot be named "${name}": that mark is a node's own.`);
    this.name = name;
    this.members = members;
  }
}

/**
 * JSON a `data` part hands on as it is (spec 7.7): written with no look inside it, at the engine's own speed. An app
 * makes one with `data(json, {description})`, never on its own.
 */
export class Raw {
  readonly json: Json;

  constructor(json: Json) {
    this.json = json;
  }
}

/**
 * A value, a group or a list with a title, a description or a format of its own (spec 3.2 to 3.4), as `value()`,
 * `group()` and `list()` make it. One without is a plain value, object or array.
 */
export class NodeWith {
  readonly kind: 'value' | 'group' | 'list';
  readonly held: Built;
  readonly words: { readonly [word: string]: string };

  constructor(kind: 'value' | 'group' | 'list', held: Built, words: { readonly [word: string]: string }) {
    this.kind = kind;
    this.held = held;
    this.words = words;
  }
}

/** A group where a tree is built: a plain object. A member that is undefined is left out. */
export interface BuiltObject { readonly [key: string]: Built | undefined }
export type BuiltGroup = BuiltObject;
/** A node of a tree as a server builds it. A plain value, object and array are a value, a group and a list. */
export type Built = null | boolean | number | string | readonly Built[] | BuiltGroup | Action | Named | NodeWith | Raw;
