/**
 * A simple server (spec section 6) for an app that has nothing of its own: it makes versions, remembers a few trees
 * so that it can answer a difference, holds a read that waits, and checks arguments. It is a part of its own, and
 * nothing else in the library needs it. An engine that already has versions, waits and its own checks writes the
 * three functions of `Server` itself and uses the other parts.
 *
 * An app is one function: what a seat sees at an address now. What an action does is attached to the action where
 * the tree is built, so it sits where the action sits.
 *
 * Whatever this server remembers between requests is a cache. A version is made from a tree's content, so a server
 * whose cache was emptied, or another server holding the same state, still knows whether a reader's version is the
 * scene's version now, and answers whole where it no longer has the tree to compare with.
 */
import { fits, type Validator } from './arguments.ts';
import { actionAt, toJson, type Action, type Built, type BuiltGroup } from './build.ts';
import { check as checkTree } from './check.ts';
import { difference } from './difference.ts';
import { fitsMap, type AppMap } from './map.ts';
import { isObject } from './json.ts';
import type { ActAnswer, ActRequest, Change, CheckAnswer, CheckRequest, Issues, JsonGroup, Path, ReadAnswer, ReadRequest, Refusal, Seated, Server, ViewOf, Viewed } from './types.ts';
import { versionOf } from './version.ts';
import { asksView, view, viewProblem, viewed } from './view.ts';

/** What an app shows one seat at one address now: a tree, another address, or a refusal. */
export type Scene =
  | { readonly tree: BuiltGroup; readonly busy?: boolean }
  | { readonly moved: string }
  | { readonly refused: string; readonly code?: string };

/** An app: what a seat sees at an address now. */
export type App<Seat> = (address: string, seat: Seat) => Scene | Promise<Scene>;

/** What taking an action gave: nothing more, a value, another address, work under way, or a refusal that only doing it found. */
export type Outcome =
  | { readonly value?: Built; readonly moved?: string; readonly busy?: boolean }
  | { readonly refused: string; readonly code?: string; readonly issues?: Issues };

/** What an action does when it is taken. It is called with arguments that fit the action's `input`. */
export type Take = (input: JsonGroup) => Outcome | void | Promise<Outcome | void>;

/** What a check finds beyond the action being off and its arguments not fitting, and the action's schema as it would be with the arguments so far. */
export type Checked =
  | { readonly input?: JsonGroup }
  | { readonly refused: string; readonly code?: string; readonly issues?: Issues; readonly input?: JsonGroup };

/** What an app attaches to an action: what it does, and what a check of it finds where the app has more to say. A check is given the arguments so far, some of which may be missing or may not fit. */
export type Does = Take | { readonly take: Take; readonly check?: (input: JsonGroup) => Checked | void | Promise<Checked | void> };

/** A way to wait: runs `run` after that many milliseconds, and answers what calls the wait off. */
export type After = (milliseconds: number, run: () => void) => () => void;

/** What a server is asked when an action is taken on a version that is no longer the scene's. */
export type StaleAsked<Seat> = {
  readonly seat: Seat;
  readonly address: string;
  readonly path: Path;
  /** The version the seat had read. */
  readonly at: string;
  /** The tree at that version, where it is still remembered. */
  readonly was: JsonGroup | undefined;
  /** The tree now. */
  readonly tree: JsonGroup;
};

export type ServeOptions<Seat> = {
  /** How many trees are remembered to answer differences from. 64 where it is not given. */
  readonly keep?: number;
  /** How many acts' keys are remembered, with their answers (spec 6.2). 256 where it is not given, and 0 keeps none. */
  readonly keys?: number;
  /** A way to wait, such as one made from a timer. Without it no read is held, and each is answered at once. */
  readonly after?: After;
  /** The longest a read is held, in seconds. 30 where it is not given. */
  readonly longest?: number;
  /** `false`: arguments are not checked here, since what each action does checks them itself. */
  readonly checkArguments?: boolean;
  /** Checks arguments against an `input` that asks more than the library's own check covers. */
  readonly validate?: Validator;
  /** `false`: differences compare every list by position (see `difference`). */
  readonly rows?: boolean;
  /** `true`: every tree the app gives is checked against the data model, and against `map` where there is one, and one that does not fit throws. For building an app. */
  readonly checked?: boolean;
  /** The app's map (map.ts), which `checked` holds every tree to. */
  readonly map?: AppMap;
  /** What names a tree's state. The library's own is made from the tree's content and is not cryptographic. */
  readonly version?: (tree: JsonGroup) => string;
  /** Whether an action chosen on an older version is refused as stale: `true`, or the sentence to refuse with. Without it none is. */
  readonly stale?: (asked: StaleAsked<Seat>) => boolean | string | Promise<boolean | string>;
};

export interface SimpleServer<Seat> extends Server<Seat> {
  /** The three requests as one seat. */
  seat(seat: Seat): Seated;
  /** Tells the server that the app's state changed without an action being taken here, so that reads it holds look again. */
  changed(): void;
  /** Empties what the server remembers. Every request is still answered rightly, a read from a version it no longer has by the whole tree. */
  forget(): void;
}

type Looked =
  | { readonly built: BuiltGroup; readonly tree: JsonGroup; readonly version: string; readonly busy: boolean }
  | { readonly moved: string }
  | { readonly sentence: string; readonly code?: string };

const refusalOf = (refused: { readonly refused: string; readonly code?: string; readonly issues?: Issues }): Refusal => ({
  sentence: refused.refused,
  ...(refused.code === undefined ? {} : { code: refused.code }),
  ...(refused.issues === undefined ? {} : { issues: refused.issues }),
});

/** A server for an app. */
export function serve<Seat>(app: App<Seat>, options: ServeOptions<Seat> = {}): SimpleServer<Seat> {
  const keep = options.keep ?? 64;
  const longest = options.longest ?? 30;
  const name = options.version ?? versionOf;
  const { after } = options;

  // The trees remembered, the oldest first. Losing any of them only makes an answer larger.
  const trees = new Map<string, JsonGroup>();
  const keyOf = (address: string, version: string): string => JSON.stringify([address, version]);
  const remember = (address: string, version: string, tree: JsonGroup): void => {
    if (keep <= 0) return;
    const key = keyOf(address, version);
    trees.delete(key);
    trees.set(key, tree);
    if (trees.size > keep) trees.delete(trees.keys().next().value as string);
  };
  const recall = (address: string, version: string): JsonGroup | undefined => trees.get(keyOf(address, version));

  // The reads that are held, each as what makes it look again.
  const held = new Set<() => void>();
  let turns = 0;
  const changed = (): void => {
    turns++;
    for (const again of [...held]) again();
  };

  const look = async (seat: Seat, address: string): Promise<Looked> => {
    if (typeof address !== 'string') return { sentence: 'A request names the address of a scene.' };
    const scene = await app(address, seat);
    if ('moved' in scene) return { moved: scene.moved };
    if ('refused' in scene) return scene.code === undefined ? { sentence: scene.refused } : { sentence: scene.refused, code: scene.code };
    const tree = toJson(scene.tree) as JsonGroup;
    if (options.checked === true) {
      const failures = [...checkTree(tree), ...(options.map === undefined ? [] : fitsMap(options.map, address, tree))];
      if (failures.length > 0) throw new Error(`The scene at ${address} does not fit the data model. ${failures.join(' ')}`);
    }
    const version = name(tree);
    remember(address, version, tree);
    return { built: scene.tree, tree, version, busy: scene.busy === true };
  };

  /** What a request sees of a tree: the tree itself, or the view it asks for (spec 6.6) with what the answer says of it. */
  const shown = (tree: JsonGroup, of: ViewOf): { readonly tree: JsonGroup; readonly said: Viewed } | undefined => {
    if (!asksView(of)) return { tree, said: {} };
    const made = view(tree, of);
    return made.ok ? { tree: made.value.tree, said: viewed(of, made.value) } : undefined;
  };

  /**
   * `was` is the tree at the reader's `since`, where a held read took it when it started: other changes while it is
   * held may push that tree out of what is remembered, and a reader of one part whose part did not change would then
   * be answered whole.
   */
  const answerRead = (looked: Looked, request: ReadRequest, kept?: JsonGroup): ReadAnswer => {
    if (!('tree' in looked)) return looked;
    const problem = viewProblem(request);
    if (problem !== undefined) return { sentence: problem, code: 'invalid' };
    const now = shown(looked.tree, request);
    if (now === undefined) return { sentence: `Nothing is at ${JSON.stringify(request.part)} now.`, code: 'gone' };
    const busy = looked.busy ? { busy: true as const } : {};
    const whole = { version: looked.version, tree: now.tree, ...now.said, ...busy };
    const { since } = request;
    if (since === undefined) return whole;
    if (since === looked.version) return { version: looked.version, since, changes: [], ...now.said, ...busy };
    const was = kept ?? recall(request.address, since);
    const before = was === undefined ? undefined : shown(was, request);
    if (before === undefined) return whole;
    const changes = difference(before.tree, now.tree, options.rows === false ? { rows: false } : {});
    // One set of the whole tree says that the tree is the smaller.
    if (changes.length === 1 && (changes[0] as Change).path.length === 0) return whole;
    return { version: looked.version, since, changes, ...now.said, ...busy };
  };

  /** How long a read may be held, in seconds. */
  const holdFor = (request: ReadRequest): number => {
    if (after === undefined) return 0;
    const asked = typeof request.wait === 'number' && request.wait > 0 ? request.wait : undefined;
    if (request.settled === true) return Math.min(asked ?? longest, longest);
    return asked === undefined ? 0 : Math.min(asked, longest);
  };
  /**
   * Whether a read is held on what was seen and what it would be answered: with `settled` while more is coming, and
   * otherwise while nothing changed. A read of a view is held while the view did not change, though the scene did.
   */
  const holds = (looked: Looked, request: ReadRequest, answer: ReadAnswer): boolean => {
    if (!('tree' in looked)) return false;
    if (request.settled === true) return looked.busy;
    return request.since !== undefined && 'changes' in answer && answer.changes.length === 0;
  };

  const read = async (seat: Seat, request: ReadRequest): Promise<ReadAnswer> => {
    const turn = turns;
    const kept = typeof request.since === 'string' ? recall(request.address, request.since) : undefined;
    const first = await look(seat, request.address);
    const answer = answerRead(first, request, kept);
    const seconds = holdFor(request);
    if (after === undefined || seconds <= 0 || !holds(first, request, answer)) return answer;
    return new Promise<ReadAnswer>((resolve, reject) => {
      let looking = false;
      let again = false;
      let over = false;
      let timeUp = false;
      const end = (settle: () => void): void => {
        over = true;
        held.delete(next);
        cancel();
        settle();
      };
      const next = (): void => {
        if (over) return;
        if (looking) {
          again = true;
          return;
        }
        looking = true;
        look(seat, request.address).then(looked => {
          looking = false;
          if (over) return;
          const answer = answerRead(looked, request, kept);
          if (timeUp || !holds(looked, request, answer)) end(() => resolve(answer));
          else if (again) {
            again = false;
            next();
          }
        }, error => {
          looking = false;
          if (!over) end(() => reject(error));
        });
      };
      const cancel = after(seconds * 1000, () => {
        timeUp = true;
        next();
      });
      held.add(next);
      // Something changed while the first look was under way: look again now.
      if (turns !== turn) next();
    });
  };

  /** The action a request names, or the refusal it gets before anything is done. */
  const find = async (seat: Seat, request: ActRequest | CheckRequest): Promise<{ readonly looked: Extract<Looked, { readonly built: BuiltGroup }>; readonly action: Action } | Refusal> => {
    const looked = await look(seat, request.address);
    if ('sentence' in looked) return looked;
    if ('moved' in looked) return { sentence: `The scene is at ${looked.moved} now.`, code: 'gone', moved: looked.moved };
    const action = Array.isArray(request.path) ? actionAt(looked.built, request.path) : undefined;
    if (action === undefined) return { sentence: `Nothing can be done at ${JSON.stringify(request.path)} now.`, code: 'gone' };
    if (action.off !== undefined) return { sentence: action.off, code: 'off' };
    return { looked, action };
  };

  // The acts whose keys are remembered, the oldest first: who sent each, what it asked, and what it was answered.
  const keys = options.keys ?? 256;
  const acted = new Map<number, { readonly key: string; readonly seat: Seat; readonly asked: string; readonly answer: Promise<ActAnswer> }>();
  let slots = 0;

  /** An act sent with a key: the answer it was given where the key is remembered, and otherwise the act, remembered. */
  const actOnce = (seat: Seat, request: ActRequest): Promise<ActAnswer> => {
    const key = request.key;
    if (typeof key !== 'string' || key === '' || keys <= 0) return act(seat, request);
    const asked = JSON.stringify([request.address, request.path, request.input ?? {}]);
    // A key is kept per seat: two seats may choose one key.
    for (const was of acted.values()) {
      if (was.key !== key || was.seat !== seat) continue;
      if (was.asked !== asked) return Promise.resolve({ taken: false, sentence: 'This key was sent with another action.', code: 'invalid' });
      return was.answer;
    }
    const answer = act(seat, request);
    const slot = slots++;
    acted.set(slot, { key, seat, asked, answer });
    // A refusal given before anything was done is not kept, so the act sent again is looked at again.
    const before = ['off', 'invalid', 'gone', 'stale', 'forbidden'];
    void answer.then(given => { if (!given.taken && given.code !== undefined && before.indexOf(given.code) >= 0) acted.delete(slot); }, () => acted.delete(slot));
    while (acted.size > keys) acted.delete(acted.keys().next().value as number);
    return answer;
  };

  const act = async (seat: Seat, request: ActRequest): Promise<ActAnswer> => {
    const { address } = request;
    const found = await find(seat, request);
    if ('sentence' in found) return { taken: false, ...found };
    const { looked, action } = found;
    const input = request.input === undefined ? {} : request.input;
    if (options.checkArguments !== false) {
      const misfit = fits(action.input, input, options.validate);
      if (misfit !== undefined) return { taken: false, ...misfit };
    }
    if (!isObject(input)) return { taken: false, sentence: 'The arguments must be given as an object, each argument under its name.', code: 'invalid' };
    const problem = viewProblem(request);
    if (problem !== undefined) return { taken: false, sentence: problem, code: 'invalid' };
    if (request.at !== undefined && request.at !== looked.version && options.stale !== undefined) {
      const verdict = await options.stale({ seat, address, path: request.path, at: request.at, was: recall(address, request.at), tree: looked.tree });
      if (verdict !== false) return { taken: false, sentence: typeof verdict === 'string' ? verdict : 'The scene has changed since it was read.', code: 'stale' };
    }
    const does = action.attached as Does | undefined;
    const take = typeof does === 'function' ? does : does?.take;
    if (typeof take !== 'function') throw new Error(`The action at ${JSON.stringify(request.path)} of ${address} has nothing attached that takes it.`);
    const outcome = (await take(input)) ?? {};
    if ('refused' in outcome) return { taken: false, ...refusalOf(outcome) };
    changed();

    // The scene once the action was recorded: its version, and where the seat said what it had read, the way there.
    const now = await look(seat, address);
    let version: string | undefined;
    let changes: Change[] | undefined;
    let said: Viewed = {};
    if ('tree' in now) {
      version = now.version;
      // Where the seat said which view it holds, the changes are between that view then and now (spec 6.6).
      const after = request.at === undefined ? undefined : shown(now.tree, request);
      if (after !== undefined) {
        said = after.said;
        if (request.at === now.version) changes = [];
        else {
          const was = recall(address, request.at as string);
          const before = was === undefined ? undefined : shown(was, request);
          if (before !== undefined) changes = difference(before.tree, after.tree, options.rows === false ? { rows: false } : {});
        }
      }
    }
    const moved = outcome.moved ?? ('moved' in now ? now.moved : undefined);
    return {
      taken: true,
      ...(version === undefined ? {} : { version }),
      ...(outcome.value === undefined ? {} : { value: toJson(outcome.value) }),
      ...(moved === undefined ? {} : { moved }),
      ...(changes === undefined || request.at === undefined ? {} : { since: request.at, changes, ...said }),
      ...(outcome.busy === true || ('tree' in now && now.busy) ? { busy: true as const } : {}),
    };
  };

  const check = async (seat: Seat, request: CheckRequest): Promise<CheckAnswer> => {
    const found = await find(seat, request);
    if ('sentence' in found) return { ok: false, ...found };
    const { action } = found;
    const input = request.input === undefined ? {} : request.input;
    let refusal = options.checkArguments === false ? undefined : fits(action.input, input, options.validate);
    let schema: JsonGroup | undefined;
    const does = action.attached as Does | undefined;
    const ask = typeof does === 'object' && does !== null ? does.check : undefined;
    if (ask !== undefined && isObject(input)) {
      const checked = (await ask(input)) ?? {};
      schema = checked.input;
      if (refusal === undefined && 'refused' in checked) refusal = refusalOf(checked);
    }
    const carried = schema === undefined ? {} : { input: schema };
    return refusal === undefined ? { ok: true, ...carried } : { ok: false, ...refusal, ...carried };
  };

  return {
    read,
    act: actOnce,
    check,
    seat: seat => ({ read: request => read(seat, request), act: request => actOnce(seat, request), check: request => check(seat, request) }),
    changed,
    forget: () => { trees.clear(); },
  };
}
