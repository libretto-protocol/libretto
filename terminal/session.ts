/**
 * The terminal presenter's session: a scene of an app held for a person, what is printed, and what a typed line does.
 * It watches the scene it shows, so what anyone changes is printed as it comes: the page whole when it opens, and
 * after that only its blocks that changed, a block being what the presenter printed between two blank lines.
 *
 * What it prints is drawn by presenters (text.ts): `terminalPresenter` for every scene, a scene's own by its address,
 * and a named part's own by its name, `conversation` and `approval` among them.
 *
 * It knows nothing of a terminal or of Node: it is given its edges, how to print and how to ask yes or no, and an app
 * (`libretto(…)`, local or remote) with the context it reads as.
 *
 *     const session = new Session(app, context, '/', { say, confirm })
 *     await session.start()
 *     await session.handle('/increment 2')
 */
import { get, isObject, keysOf, kindOf, markOf, membersOf, partName } from '../src/json.ts';
import { at } from '../src/path.ts';
import { messagesOf, conversationsIn, type Conversation } from '../src/conversations.ts';
import { linkLabel, wordsOf } from '../src/presenter.ts';
import type { Protocol } from '../src/scenes.ts';
import { wholeAnswers } from '../src/whole.ts';
import type { ActAnswer, Json, JsonGroup, Path, ReadAnswer } from '../src/types.ts';
import { ask, helpText, conversationControls, conversationMessage, conversationName, typedOf, type CliPresenter, type CliRenderer, type Style, type TerminalPresented } from './text.ts';

export type SessionEdges = {
  /** Prints text, one or more lines. */
  readonly say: (text: string) => void;
  /** Asks a yes or no; where it is not given, an action that cannot be undone is taken without asking. */
  readonly confirm?: (question: string) => Promise<boolean>;
  readonly prompt?: (prompt: string) => void;
  /** How the text is drawn in colour, where the screen has colour. */
  readonly style?: Style;
};

/** The presenters a session draws with, beside the usual ones: a scene's own by its address, a part's by its name. */
export type TerminalLook = {
  /** What draws each kind and named part: `cliPresenter`, or a presenter of one's own. */
  readonly presenter: CliPresenter;
  /** Whole scenes drawn their own way, by address. */
  readonly scenes?: { readonly [address: string]: CliRenderer };
};

/** What a person is told when a scene being followed cannot be read. */
export const following = (address: string, error: unknown): string =>
  `${address} could not be read: ${(error instanceof Error ? error.message : String(error)).replace(/\.$/, '')}. It is read again each second.`;

/** What a session needs of an app: to watch a scene, and to act in it. */
export type SessionApp<Context> = Pick<Protocol<Context>, 'watch' | 'act' | 'read'>;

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
  private focused: Conversation | undefined;
  private readonly reported = new Set<Json>();
  get inConversation(): boolean { return !!this.focused; }
  get prompt(): string { return this.focused ? this.focused.key + '> ' : '> '; }

  private focus(conversation?: Conversation): void {
    this.focused = conversation;
    this.reported.clear();
    this.edges.prompt?.(this.prompt);
  }

  /** Whether the session still runs: `:quit` ends it. */
  running = true;

  constructor(app: SessionApp<Context>, context: Context, address: string, edges: SessionEdges, look: TerminalLook) {
    if (look?.presenter === undefined) throw new Error('Give a presenter, such as cliPresenter.');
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
    const { presenter } = this.look;
    const rendererOf = (node: Json | undefined): CliRenderer => {
      const part = partName(node);
      if (part !== undefined) return presenter[part] ?? presenter.group as CliRenderer;
      const kind = kindOf(node);
      return presenter[kind === 'list' || kind === 'group' || kind === 'action' ? kind : 'value'] as CliRenderer;
    };
    const presented = (key: string, node: Json | undefined, at: Path): TerminalPresented => ({
      address: this.address,
      key,
      node,
      path: at,
      tree,
      style,
      typed: where => typedOf(tree, where),
      draw: (name, inner, where) => drawn(name, inner, where),
    });
    // A value, a group, a list and data are labelled by their own title, or their key (spec 3.7).
    const drawn = (name: string, inner: Json | undefined, where: Path): string[] => {
      const mark = markOf(inner);
      const label = mark === 'value' || mark === 'group' || mark === 'list' || mark === 'data' ? wordsOf(inner).title ?? name : name;
      return rendererOf(inner)(presented(label, inner, where));
    };
    if (this.focused) {
      const { title, path, node } = this.focused;
      // Keep controls in the usual change log. Transcript lines are printed once by ID.
      return [style('heading', title), ...conversationControls(presented(title, node, path))];
    }
    // A scene is its members a blank line apart, unless it is drawn its own way.
    const own = this.look.scenes?.[this.address];
    if (own !== undefined) return own(presented('', tree, []));
    const members = membersOf(tree);
    const blocks = keysOf(members).map(name => drawn(name, get(members, name), [name]));
    return blocks.flatMap((block, index) => index === 0 ? block : ['', ...block]);
  }

  private printReplies(): void {
    if (!this.focused) return;
    const fresh: string[] = [];
    for (const message of messagesOf(this.focused.node)) {
      if (message.status === 'writing' || this.reported.has(message.id!)) continue;
      this.reported.add(message.id!);
      fresh.push(conversationMessage(message, this.style));
    }
    if (fresh.length) this.edges.say(fresh.join('\n'));
  }

  /** The page printed whole. */
  draw(): void {
    const tree = this.tree;
    if (tree === undefined) return;
    this.reported.clear();
    this.printed = this.page(tree, noColour);
    this.edges.say([this.style('heading', this.address), '', ...this.page(tree, this.style), '', this.style('dim', this.focused ? 'Type a message. :back returns to the scene.' : ':help for help.')].join('\n'));
    this.printReplies();
  }

  /** What changed since the page was last printed: each block whose text is new, and each that has gone. */
  refresh(): void {
    const tree = this.tree;
    if (tree === undefined || this.printed === undefined) return;
    if (this.focused) {
      const node = at(tree, this.focused.path);
      if (!isObject(node) || node.$ !== 'conversation') { this.focus(); return this.draw(); }
      this.focused = { ...this.focused, node };
      this.printReplies();
    }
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
    this.focus();
    this.address = address;
    this.tree = undefined;
    this.printed = undefined;
    let moved: string | undefined;
    let watching = false;
    const stop = await this.app.watch(this.context, { address }, wholeAnswers(this.app.read, this.context, address, given => {
      const answer = given as ReadAnswer & JsonGroup;
      if (!this.running || this.address !== address) return;
      if (typeof answer.moved === 'string') {
        if (watching && answer.moved !== address) void this.open(answer.moved, false).catch(error => this.edges.say(String(error)));
        else moved = answer.moved;
        return;
      }
      if (!isObject(answer.tree)) {
        this.tree = undefined; this.printed = undefined; this.focus();
        return this.edges.say(this.style('refusal', typeof answer.sentence === 'string' ? answer.sentence : 'This scene cannot be read.'));
      }
      const first = this.tree === undefined;
      this.tree = answer.tree;
      if (first) this.draw();
      else this.refresh();
    }), error => {
      // Told once for a run of failed reads: the scene is read again each second until one succeeds.
      if (this.running && this.address === address) this.edges.say(this.style('refusal', following(address, error)));
    });
    if (!this.running || this.address !== address) return stop();
    this.stop = stop;
    watching = true;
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
    if ('say' in asked && this.focused) {
      const say = this.focused.node.say;
      if (this.focused.node.open === false || !isObject(say) || say.$ !== 'action' || typeof say.off === 'string') {
        return this.edges.say(isObject(say) && typeof say.off === 'string' ? say.off : 'This conversation is read-only.');
      }
      const properties = isObject(say.input) && isObject(say.input.properties) ? say.input.properties : {};
      if (Object.keys(properties).some(name => name !== 'text')) {
        const parsed = ask('/say ' + line, { say });
        if ('problem' in parsed) return this.edges.say(parsed.problem);
        if ('act' in parsed) return this.act([...this.focused.path, '$say'], parsed.input, say.effect === 'destroy');
      }
      return this.act([...this.focused.path, '$say'], { text: line }, say.effect === 'destroy');
    }
    if ('say' in asked) return this.edges.say(this.style('refusal', 'A line here starts with / for a command or : for the terminal. :help lists them.'));
    if ('open' in asked) return this.open(asked.open);
    if ('act' in asked) return this.act(asked.act, asked.input, asked.destroy);
    switch (asked.own) {
      case 'open':
        return asked.words[0] === undefined ? this.edges.say(this.style('refusal', ':open takes an address, such as :open /orders.')) : this.open(asked.words[0]);
      case 't': {
        const tree = this.tree ?? {};
        const conversations = conversationsIn(tree);
        const name = (conversation: Conversation) => conversationName(conversation.path);
        if (!asked.words.length) return this.edges.say(conversations.map(conversation => conversation.title + ' · :t ' + name(conversation)).join('\n') || 'No conversations here.');
        const conversation = conversations.find(conversation => name(conversation) === asked.words.join(' '));
        if (!conversation) return this.edges.say('No such conversation. :t lists the conversations here.');
        this.focus(conversation);
        return this.draw();
      }
      case 'back':
        if (this.focused) { this.focus(); return this.draw(); }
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
