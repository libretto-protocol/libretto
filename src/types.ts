/**
 * The types the library's parts share. This file holds types only, so importing from it costs nothing when the code
 * runs: every part imports it with `import type`.
 *
 * A tree has two forms here.
 *
 * The **written form** is the JSON of spec section 4, held as the values `JSON.parse` gives: a group is a plain
 * object, a list is an array, and an action or a named part is an object with the member `$`. A key that starts with
 * `$` is held as it is written, with one more `$` in front. Reading a tree, finding a path, applying a difference and
 * making one all work on this form, so nothing is wrapped and nothing is converted on the way in or out.
 *
 * The **built form** is what a server makes a tree from (`build.ts`): an action and a named part are objects of
 * their own kind, which no data can pass for.
 *
 * A plain object does not keep the place of a key that reads as a whole number: JavaScript puts such keys first, in
 * rising order. Spec 3.2 gives that place no meaning, so a plain object conforms.
 */

/** A value of the written form. */
export type Json = null | boolean | number | string | JsonList | JsonObject;
export type JsonList = readonly Json[];
export interface JsonObject { readonly [name: string]: Json }
/** A JSON object: a group, a named part or an action. */
export type JsonGroup = JsonObject;

/** One step of a path (spec 3.6): a key, a field or a row's `id` as a string, or a position as a whole number. */
export type Step = string | number;
export type Path = readonly Step[];

/** One change of a difference (spec 5.2). A node in `set` or `insert` is in the written form. */
export type Change =
  | { readonly path: Path; readonly set: Json; readonly before?: Step }
  | { readonly path: Path; readonly remove: true }
  | { readonly path: Path; readonly insert: readonly Json[]; readonly before?: Step }
  | { readonly path: Path; readonly append: string }
  | { readonly path: Path; readonly move: true; readonly before?: Step };

/** What a function answers where failing is expected: the value, or why not, as a sentence. */
export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly sentence: string };

/** Caps a caller sets on a difference that comes from somewhere it does not trust. */
export type Limits = {
  /** The most changes one difference may hold. */
  readonly changes?: number;
  /** The most steps one path may hold. */
  readonly steps?: number;
  /** The greatest length of one string step. */
  readonly stepLength?: number;
};

/** By argument: a sentence for each argument that did not fit (spec 6.3). */
export type Issues = { readonly [argument: string]: string };

/** A refusal (spec 6.3). */
/** `moved`: on a refused act or check at an address that has moved, where the scene is now (spec 6.2). */
export type Refusal = { readonly sentence: string; readonly code?: string; readonly issues?: Issues; readonly moved?: string };

/** Which view of a scene a reader wants (spec 6.6): one part of it, and long lists of rows by their last rows. */
export type ViewOf = { readonly part?: Path; readonly last?: number };
/** A list that a view shortened: where it is, and how many rows it has in the scene. */
export type Cut = { readonly path: Path; readonly count: number };
/** What an answer says of the view it carries: the part that was asked for, and the lists that were shortened. */
export type Viewed = { readonly part?: Path; readonly cut?: readonly Cut[] };

export type ReadRequest = { readonly address: string; readonly since?: string; readonly wait?: number; readonly settled?: boolean } & ViewOf;
/** `key`: made by the seat for this one act, so that the act sent again is answered and not done twice (spec 6.2). */
export type ActRequest = { readonly address: string; readonly path: Path; readonly input?: Json; readonly at?: string; readonly key?: string } & ViewOf;
export type CheckRequest = { readonly address: string; readonly path: Path; readonly input?: Json };

/** The whole tree (spec 6.1). */
export type Whole = { readonly version: string; readonly tree: JsonGroup; readonly busy?: true } & Viewed;
/** A difference from the version the reader holds. With no changes, nothing changed. */
export type Difference = { readonly version: string; readonly since: string; readonly changes: readonly Change[]; readonly busy?: true } & Viewed;
/** The scene is at another address. */
export type Moved = { readonly moved: string };
/** A refused read has a sentence, a code where there is one, and no `taken`. */
export type ReadRefused = { readonly sentence: string; readonly code?: string };
export type ReadAnswer = Whole | Difference | Moved | ReadRefused;

/** The action was taken (spec 6.2). */
export type Taken = {
  readonly taken: true;
  readonly version?: string;
  readonly value?: Json;
  readonly moved?: string;
  readonly since?: string;
  readonly changes?: readonly Change[];
  readonly busy?: true;
} & Viewed;
export type NotTaken = { readonly taken: false; readonly sentence: string; readonly code?: string; readonly issues?: Issues };
export type ActAnswer = Taken | NotTaken;

/** What a check answers (spec 6.5). `input` is the action's schema as it would be with the arguments given. */
export type CheckAnswer =
  | { readonly ok: true; readonly input?: JsonGroup }
  | { readonly ok: false; readonly sentence: string; readonly code?: string; readonly issues?: Issues; readonly input?: JsonGroup };

/** A server (spec 6): three functions, each called as one seat. */
export interface Server<Seat> {
  read(seat: Seat, request: ReadRequest): Promise<ReadAnswer>;
  act(seat: Seat, request: ActRequest): Promise<ActAnswer>;
  check(seat: Seat, request: CheckRequest): Promise<CheckAnswer>;
}

/** The same three functions with the seat already said: what a reader asks, and what a binding carries. */
export interface Seated {
  read(request: ReadRequest): Promise<ReadAnswer>;
  act(request: ActRequest): Promise<ActAnswer>;
  check(request: CheckRequest): Promise<CheckAnswer>;
}
