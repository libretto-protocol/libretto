/**
 * A reader's side (spec 5.3 and section 6): it holds one scene's tree and its version, asks the three requests as
 * one seat, applies the differences it is answered, and reads the scene whole where a difference does not fit.
 *
 * It is built on the three functions of `Seated` and on `apply`, and on nothing else: a binding gives it the three
 * functions, and a server in the same process gives them directly.
 */
import { apply } from './apply.ts';
import type { ActAnswer, ActRequest, Change, CheckAnswer, CheckRequest, Cut, Json, JsonGroup, Limits, Path, ReadRefused, ReadRequest, Seated, ViewOf } from './types.ts';

/** What one read brought. */
export type Seen = {
  /** The address that was read, after any `moved`. */
  readonly address: string;
  /** The tree now, or undefined where the read was refused. */
  readonly tree: JsonGroup | undefined;
  readonly version: string | undefined;
  /** The changes that were applied, none where nothing changed. Undefined where the tree came whole or the read was refused. */
  readonly changes: readonly Change[] | undefined;
  /** Whether more is coming (spec 6.4), as the answer said it. */
  readonly busy: boolean;
  /** The refusal, where the read was refused. */
  readonly refusal: ReadRefused | undefined;
  /** True where a difference did not fit and the scene was read whole in its place. */
  readonly reread: boolean;
};

/** How many times one read follows `moved` or reads again before it gives up. */
const HOPS = 8;

export class Reader {
  /** The address of the scene this reader is at. */
  address: string;
  /** The tree it holds, in the written form. Never written to: each change gives a new tree that shares what did not change. */
  tree: JsonGroup | undefined;
  /** The version of that tree. */
  version: string | undefined;
  /** Whether the last answer said that more is coming. */
  busy: boolean;
  /** The lists the last answer said were shortened (spec 6.6), none where the tree it holds is the whole scene. */
  cut: readonly Cut[];
  /** Which view of the scene it reads (spec 6.6). Empty: the whole scene. */
  private of: ViewOf;
  private readonly seated: Seated;
  private readonly limits: Limits;

  /**
   * A reader at an address, asking as one seat. The limits cap the differences it takes (see `apply`). With a view it
   * reads one part of the scene, or long lists by their last rows.
   */
  constructor(seated: Seated, address: string, limits: Limits = {}, of: ViewOf = {}) {
    this.seated = seated;
    this.address = address;
    this.limits = limits;
    this.of = of;
    this.tree = undefined;
    this.version = undefined;
    this.busy = false;
    this.cut = [];
  }

  /**
   * Goes to another address, or to another view where one is given. What was held belongs to the scene or the view
   * left behind, and is dropped.
   */
  open(address: string, of?: ViewOf): void {
    this.address = address;
    if (of !== undefined) this.of = of;
    this.tree = undefined;
    this.version = undefined;
    this.busy = false;
    this.cut = [];
  }

  /**
   * Reads the scene: whole where nothing is held, and from the version held where something is. It follows `moved`,
   * and it reads whole where the difference it is answered does not fit or starts from another version.
   */
  async read(how: { readonly wait?: number; readonly settled?: boolean } = {}): Promise<Seen> {
    let reread = false;
    for (let hop = 0; hop < HOPS; hop++) {
      const request: ReadRequest = {
        address: this.address,
        ...this.of,
        ...(this.version === undefined || this.tree === undefined ? {} : { since: this.version }),
        ...(reread || how.wait === undefined ? {} : { wait: how.wait }),
        ...(reread || how.settled === undefined ? {} : { settled: how.settled }),
      };
      const answer = await this.seated.read(request) as { readonly [member: string]: unknown };
      if (answer === null || typeof answer !== 'object') break;
      if (typeof answer.moved === 'string') {
        this.open(answer.moved);
        continue;
      }
      const busy = answer.busy === true;
      const cut = Array.isArray(answer.cut) ? answer.cut as readonly Cut[] : [];
      if (typeof answer.version === 'string' && answer.tree !== null && typeof answer.tree === 'object' && !Array.isArray(answer.tree)) {
        this.tree = answer.tree as JsonGroup;
        this.version = answer.version;
        this.busy = busy;
        this.cut = cut;
        return { address: this.address, tree: this.tree, version: this.version, changes: undefined, busy, refusal: undefined, reread };
      }
      if (typeof answer.version === 'string' && Array.isArray(answer.changes)) {
        const changes = answer.changes as readonly Change[];
        // The reader moved on while this read was under way, as an act brings it on: the difference is from a version
        // it no longer holds, so it reads again from the one it holds, and not whole.
        if (this.tree !== undefined && this.version !== undefined && request.since !== this.version) continue;
        const applied = this.tree !== undefined && answer.since === this.version ? apply(this.tree, changes, this.limits) : undefined;
        if (applied !== undefined && applied.ok) {
          this.tree = applied.value;
          this.version = answer.version;
          this.busy = busy;
          this.cut = cut;
          return { address: this.address, tree: this.tree, version: this.version, changes, busy, refusal: undefined, reread };
        }
        // The difference is dropped whole, and the scene is read whole (spec 5.3).
        this.tree = undefined;
        this.version = undefined;
        reread = true;
        continue;
      }
      if (typeof answer.sentence === 'string') {
        this.open(this.address);
        const refusal: ReadRefused = typeof answer.code === 'string' ? { sentence: answer.sentence, code: answer.code } : { sentence: answer.sentence };
        return { address: this.address, tree: undefined, version: undefined, changes: undefined, busy: false, refusal, reread };
      }
      break;
    }
    throw new Error(`The read of ${this.address} was not answered with a tree, a difference that fits, or a refusal.`);
  }

  /**
   * Takes an action, saying the version held as `at`. Where the answer carries the changes from there, they are
   * applied, and the scene is read whole where they do not fit. Where the action took the seat to another address,
   * the reader goes there, and the next read reads it. Where the answer carries no changes, the reader still holds
   * the tree it had, and the next read brings it on.
   */
  async act(path: Path, input?: Json): Promise<ActAnswer> {
    const request: ActRequest = {
      address: this.address,
      path,
      ...(input === undefined ? {} : { input }),
      ...(this.version === undefined || this.tree === undefined ? {} : { at: this.version, ...this.of }),
    };
    const answer = await this.seated.act(request);
    if (answer === null || typeof answer !== 'object' || answer.taken !== true) return answer;
    this.busy = answer.busy === true;
    if (typeof answer.moved === 'string') {
      this.open(answer.moved);
      return answer;
    }
    if (typeof answer.version === 'string' && Array.isArray(answer.changes)) {
      const applied = this.tree !== undefined && answer.since === this.version ? apply(this.tree, answer.changes, this.limits) : undefined;
      if (applied !== undefined && applied.ok) {
        this.tree = applied.value;
        this.version = answer.version;
        this.cut = Array.isArray(answer.cut) ? answer.cut : [];
      } else {
        this.tree = undefined;
        this.version = undefined;
        await this.read();
      }
    }
    return answer;
  }

  /** Asks what an act would be answered, and does nothing (spec 6.5). */
  check(path: Path, input?: Json): Promise<CheckAnswer> {
    const request: CheckRequest = { address: this.address, path, ...(input === undefined ? {} : { input }) };
    return this.seated.check(request);
  }
}
