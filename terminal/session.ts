/**
 * The terminal presenter's session: a scene of an app held for a person, what is printed, and what a typed line does.
 * It watches the scene it shows, so what anyone changes is printed as it comes: the page whole when it opens, and
 * after that only its blocks that changed, a block being what the presenter printed between two blank lines.
 *
 * What it prints is drawn by presenters (text.ts): `terminalPresenter` for every scene, a scene's own by its address,
 * and a named part's own by its name, `talk` and `card` among them.
 *
 * It knows nothing of a terminal or of Node: it is given its edges, how to print and how to ask yes or no, and an app
 * (`libretto(…)`, local or remote) with the context it reads as.
 *
 *     const session = new Session(app, context, '/', { say, confirm })
 *     await session.start()
 *     await session.handle('/increment 2')
 */
import { isObject, partName } from '../src/json.ts';
import type { Protocol } from '../src/scenes.ts';
import type { ActAnswer, Json, JsonGroup, Path, ReadAnswer } from '../src/types.ts';
import { ask, helpText, partPresenters, terminalPresenter, typedOf, type Style, type TerminalPresented, type TerminalPresenter } from './text.ts';

export type SessionEdges = {
  /** Prints text, one or more lines. */
  readonly say: (text: string) => void;
  /** Asks a yes or no; where it is not given, an action that cannot be undone is taken without asking. */
  readonly confirm?: (question: string) => Promise<boolean>;
  /** How the text is drawn in colour, where the screen has colour. */
  readonly style?: Style;
};

/** The presenters a session draws with, beside the usual ones: a scene's own by its address, a part's by its name. */
export type TerminalLook = {
  readonly presenter?: TerminalPresenter;
  readonly scenes?: { readonly [address: string]: TerminalPresenter };
  readonly parts?: { readonly [name: string]: TerminalPresenter };
};

/** What a session needs of an app: to watch a scene, and to act in it. */
export type SessionApp<Context> = Pick<Protocol<Context>, 'watch' | 'act'>;

const noColour: Style = (_kind, text) => text;
/** A printed line without its colour codes. */
const bare = (text: string): string => text.replace(/\x1b\[[0-9;]*m/g, '');

/** A page's lines as blocks, a block being the lines between two blank lines, each named by its first line's key. */
function blocks(lines: readonly string[]): Array<{ readonly name: string; readonly text: string }> {
  const found: Array<{ name: string; text: string }> = [];
  let current: string[] = [];
  const close = (): void => {
    if (current.length === 0) return;
    const first = bare(current[0] as string).trim();
    // A command is named by itself, which an action's `off` reason, with its own colon, does not change.
    const colon = first.indexOf(':');
    const name = first.startsWith('/') ? first.split(/\s/)[0] as string : colon > 0 ? first.slice(0, colon) : first;
    found.push({ name, text: current.join('\n') });
    current = [];
  };
  for (const line of lines) {
    if (line === '') close();
    else current.push(line);
  }
  close();
  return found;
}

export class Session<Context> {
  private readonly app: SessionApp<Context>;
  private readonly context: Context;
  private readonly edges: SessionEdges;
  private readonly style: Style;
  private readonly look: TerminalLook;
  private readonly behind: string[] = [];
  /** The address shown, and its tree as the watch last told it. */
  address: string;
  private tree: JsonGroup | undefined;
  private stop: (() => void) | undefined;
  private printed: readonly string[] | undefined;
  /** Whether the session still runs: `:quit` ends it. */
  running = true;

  constructor(app: SessionApp<Context>, context: Context, address: string, edges: SessionEdges, look: TerminalLook = {}) {
    this.app = app;
    this.context = context;
    this.address = address;
    this.edges = edges;
    this.style = edges.style ?? noColour;
    this.look = look;
  }

  /** Opens the first scene. */
  async start(): Promise<void> {
    await this.open(this.address, false);
  }

  /** Stops watching. */
  close(): void {
    this.running = false;
    this.stop?.();
    this.stop = undefined;
  }

  /** The scene as lines: by its own presenter where it has one, and otherwise by the presenter of every scene. */
  private page(tree: JsonGroup, style: Style): string[] {
    const every = this.look.presenter ?? terminalPresenter;
    const parts = { ...partPresenters, ...this.look.parts };
    const presented = (key: string, node: Json | undefined, at: Path): TerminalPresented => ({
      address: this.address,
      key,
      node,
      path: at,
      tree,
      style,
      typed: where => typedOf(tree, where),
      draw: (name, inner, where) => {
        const part = isObject(inner) ? partName(inner) : undefined;
        const own = part === undefined ? undefined : parts[part];
        return (own ?? every)(presented(name, inner, where));
      },
    });
    return (this.look.scenes?.[this.address] ?? every)(presented('', tree, []));
  }

  /** The page printed whole. */
  draw(): void {
    const tree = this.tree;
    if (tree === undefined) return;
    this.printed = this.page(tree, noColour);
    this.edges.say([this.style('heading', this.address), '', ...this.page(tree, this.style), '', this.style('dim', ':help for help.')].join('\n'));
  }

  /** What changed since the page was last printed: each block whose text is new, and each that has gone. */
  refresh(): void {
    const tree = this.tree;
    if (tree === undefined || this.printed === undefined) return;
    const was = blocks(this.printed);
    const plainNow = this.page(tree, noColour);
    if (plainNow.join('\n') === this.printed.join('\n')) return;
    const now = blocks(plainNow);
    const styled = blocks(this.page(tree, this.style));
    this.printed = plainNow;
    const before = new Set(was.map(block => block.text));
    const parts = now.flatMap((block, index) => before.has(block.text) ? [] : [styled[index]?.text ?? block.text]);
    const names = new Set(now.map(block => block.name));
    for (const block of was) if (!names.has(block.name)) parts.push(`${block.name}: gone`);
    if (parts.length > 0) this.edges.say(`${this.style('heading', 'Changed:')}\n${parts.join('\n\n')}`);
  }

  /** Opens an address and prints it, or says why it cannot be read; from then on, prints what changes there. */
  async open(address: string, remember = true): Promise<void> {
    if (remember && this.tree !== undefined) this.behind.push(this.address);
    this.stop?.();
    this.stop = undefined;
    this.address = address;
    this.tree = undefined;
    this.printed = undefined;
    let moved: string | undefined;
    const stop = await this.app.watch(this.context, { address }, given => {
      const answer = given as ReadAnswer & JsonGroup;
      if (!this.running || this.address !== address) return;
      if (typeof answer.moved === 'string') return void (moved = answer.moved);
      if (!isObject(answer.tree)) return this.edges.say(this.style('refusal', typeof answer.sentence === 'string' ? answer.sentence : 'This scene cannot be read.'));
      const first = this.tree === undefined;
      this.tree = answer.tree;
      if (first) this.draw();
      else this.refresh();
    });
    if (!this.running || this.address !== address) return stop();
    this.stop = stop;
    if (moved !== undefined) return this.open(moved, false);
  }

  private async act(path: Path, input: JsonGroup, destroy: boolean): Promise<void> {
    if (destroy && this.edges.confirm !== undefined && !(await this.edges.confirm('This cannot be undone. Do it? (yes/no)'))) return this.edges.say('Nothing was done.');
    const answer = await this.app.act(this.context, { address: this.address, path, input }) as ActAnswer & JsonGroup;
    if (answer.taken !== true) {
      const issues = isObject(answer.issues) ? answer.issues : undefined;
      const listed = issues === undefined ? '' : `\n${Object.entries(issues).map(([name, sentence]) => `  ${name}: ${String(sentence)}`).join('\n')}`;
      return this.edges.say(this.style('refusal', `${issues === undefined ? String(answer.sentence) : 'The arguments do not fit.'}${listed}`));
    }
    if (typeof answer.moved === 'string') return this.open(answer.moved);
    if (answer.value !== undefined) this.edges.say(this.style('dim', `It gave ${JSON.stringify(answer.value)}.`));
    // The watch has told what the act changed by now; what it tells later is printed when it does.
    this.refresh();
  }

  /** One typed line. */
  async handle(line: string): Promise<void> {
    if (line.trim() === '') return;
    const asked = ask(line, this.tree ?? {});
    if ('problem' in asked) return this.edges.say(this.style('refusal', asked.problem));
    if ('say' in asked) return this.edges.say(this.style('refusal', 'A line here starts with / for a command or : for the terminal. :help lists them.'));
    if ('open' in asked) return this.open(asked.open);
    if ('act' in asked) return this.act(asked.act, asked.input, asked.destroy);
    switch (asked.own) {
      case 'open':
        return asked.words[0] === undefined ? this.edges.say(this.style('refusal', ':open takes an address, such as :open /orders.')) : this.open(asked.words[0]);
      case 'back':
        return this.behind.length === 0 ? this.edges.say(this.style('refusal', 'There is nothing to go back to.')) : this.open(this.behind.pop() as string, false);
      case 'redraw':
        return this.draw();
      case 'help':
        return this.edges.say(helpText(this.tree, this.style));
      case 'quit':
        this.close();
        return;
      default:
        return this.edges.say(this.style('refusal', `The terminal has no :${asked.own}. :help lists what it has.`));
    }
  }
}
