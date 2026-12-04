/**
 * The terminal face's session: what is printed and what a typed line does, the same wherever the face runs. A real
 * terminal (node/terminal.ts) and a terminal drawn in a browser page (web/terminal.ts) each give it only their edges:
 * how to print, how to ask yes or no, and how to wait. One client with two faces, and nothing of either written twice.
 *
 * It uses no timer of its own and nothing of Node or a browser: `pause` is given.
 */
import { at } from './path.ts';
import { get, isObject } from './json.ts';
import { Reader } from './reader.ts';
import { ask, changedText, helpText, pageText, talkLines, talkText, type Style } from './terminal.ts';
import type { Json, JsonGroup, Path, Seated } from './types.ts';

export type SessionEdges = {
  /** Prints text, one or more lines. */
  readonly say: (text: string) => void;
  /** Asks a yes or no; where it is not given, an action that cannot be undone is taken without asking. */
  readonly confirm?: (question: string) => Promise<boolean>;
  /** Waits that many milliseconds. */
  readonly pause: (milliseconds: number) => Promise<void>;
  /** How the text is drawn in colour, where the screen has colour. */
  readonly style?: Style;
  /** Told whenever the session moves between a page and a talk, so that the prompt can follow: `>` or `You>`. */
  readonly prompt?: (inTalk: boolean) => void;
};

export class Session {
  readonly reader: Reader;
  private readonly edges: SessionEdges;
  private readonly style: Style;
  private readonly behind: string[] = [];
  private talk: { readonly path: Path; readonly name: string } | undefined;
  private printed: JsonGroup | undefined;
  private readonly heard = new Set<string>();
  /** Lines said here that the screen already shows as typed, so that the talk does not print them twice. */
  private readonly echoed: string[] = [];
  private generation = 0;
  /** Whether the session still runs: `:quit` ends it. */
  running = true;

  constructor(seated: Seated, address: string, edges: SessionEdges) {
    this.reader = new Reader(seated, address);
    this.edges = edges;
    this.style = edges.style ?? ((_kind, text) => text);
  }

  /** Whether a talk is open, for the prompt. */
  get inTalk(): boolean { return this.talk !== undefined; }

  /** Opens the first scene and follows it. */
  async start(): Promise<void> {
    await this.open(this.reader.address, false);
    void this.follow();
  }

  /** Waits for work under way to end, and prints what it changed: for a script whose lines have all been read. */
  async settle(): Promise<void> {
    if (this.running && this.reader.busy) {
      await this.reader.read({ settled: true, wait: 30 });
      this.refresh();
    }
  }

  private setPrompt(): void { this.edges.prompt?.(this.talk !== undefined); }

  private talkNode(): JsonGroup | undefined {
    if (this.talk === undefined || this.reader.tree === undefined) return undefined;
    const node = at(this.reader.tree, this.talk.path);
    return isObject(node) ? node : undefined;
  }

  /** The page or the talk printed whole. */
  draw(): void {
    const tree = this.reader.tree;
    if (tree === undefined) return;
    this.printed = tree;
    const node = this.talkNode();
    if (this.talk !== undefined && node !== undefined) {
      for (const line of talkLines(node)) this.heard.add(line.id);
      this.edges.say(talkText(this.talk.name, node, this.style));
    } else this.edges.say(pageText(this.reader.address, tree, this.style));
  }

  /** What changed since the page or the talk was last printed. */
  refresh(): void {
    const tree = this.reader.tree;
    if (tree === undefined || this.printed === undefined || tree === this.printed) return;
    const before = this.printed;
    this.printed = tree;
    const node = this.talkNode();
    if (this.talk !== undefined && node !== undefined) {
      const own = new Set(((get(node, 'lines') as Json[] | undefined) ?? []).filter(line => isObject(line) && get(line, 'own') === true).map(line => String(get(line as JsonGroup, 'id'))));
      for (const line of talkLines(node, this.style)) if (!this.heard.has(line.id)) {
        this.heard.add(line.id);
        if (own.has(line.id) && this.echoed.length > 0) {
          this.echoed.shift();
          continue;
        }
        this.edges.say(line.text);
      }
      return;
    }
    const text = changedText(before, tree, this.style);
    if (text !== undefined) this.edges.say(text);
  }

  /** Opens an address and prints it, or says why it cannot be read. */
  async open(address: string, remember = true): Promise<void> {
    if (remember && this.reader.tree !== undefined) this.behind.push(this.reader.address);
    this.generation++;
    this.talk = undefined;
    this.heard.clear();
    this.setPrompt();
    this.reader.open(address);
    const seen = await this.reader.read();
    if (seen.refusal !== undefined) this.edges.say(this.style('refusal', seen.refusal.sentence));
    else this.draw();
  }

  /** Reads the scene again and again, each read held until something changes, and prints what changed. */
  private async follow(): Promise<void> {
    while (this.running) {
      const mine = this.generation;
      try {
        if (this.reader.tree === undefined) {
          await this.edges.pause(500);
          continue;
        }
        const seen = await this.reader.read({ wait: 25 });
        if (mine === this.generation) this.refresh();
        // A server that holds no read answers at once with nothing changed: look again after a pause (bindings/http.md section 2).
        if (seen.changes !== undefined && seen.changes.length === 0 && !seen.reread) await this.edges.pause(1000);
      } catch (error) {
        this.edges.say(this.style('refusal', `The server could not be read: ${error instanceof Error ? error.message : String(error)}`));
        await this.edges.pause(2000);
      }
    }
  }

  private async act(path: Path, input: JsonGroup, destroy: boolean): Promise<void> {
    if (destroy && this.edges.confirm !== undefined && !(await this.edges.confirm('This cannot be undone. Do it? (yes/no)'))) return this.edges.say('Nothing was done.');
    const answer = await this.reader.act(path, input);
    if (!answer.taken) {
      const issues = answer.issues === undefined ? '' : `\n${Object.entries(answer.issues).map(([name, sentence]) => `  ${name}: ${sentence}`).join('\n')}`;
      return this.edges.say(this.style('refusal', `${answer.issues === undefined ? answer.sentence : 'The arguments do not fit.'}${issues}`));
    }
    if (answer.moved !== undefined) {
      this.behind.push(this.reader.address);
      this.generation++;
      this.talk = undefined;
      this.setPrompt();
      await this.reader.read();
      return this.draw();
    }
    if (answer.value !== undefined) this.edges.say(this.style('dim', `It gave ${JSON.stringify(answer.value)}.`));
    if (this.reader.tree === undefined || answer.changes === undefined) await this.reader.read();
    this.refresh();
  }

  /**
   * One typed line. In a talk, a line with no `/` or `:` is said in it; `echoed` says the screen already shows it as
   * typed, so that the talk does not print it again.
   */
  async handle(line: string, echoed = false): Promise<void> {
    if (line.trim() === '') return;
    const tree = this.reader.tree ?? {};
    if (this.talk !== undefined && !line.trim().startsWith('/') && !line.trim().startsWith(':')) {
      if (echoed) this.echoed.push(line.trim());
      return this.act([...this.talk.path, 'say'], { line: line.trim() }, false);
    }
    const asked = ask(line, tree);
    if ('problem' in asked) return this.edges.say(this.style('refusal', asked.problem));
    if ('say' in asked) return this.edges.say(this.style('refusal', 'A line here starts with / for a command or : for the terminal. :help lists them.'));
    if ('open' in asked) return this.open(asked.open);
    if ('talk' in asked) {
      this.talk = { path: asked.talk, name: asked.name };
      this.heard.clear();
      this.setPrompt();
      return this.draw();
    }
    if ('act' in asked) return this.act(asked.act, asked.input, asked.destroy);
    switch (asked.own) {
      case 'open':
        return asked.words[0] === undefined ? this.edges.say(this.style('refusal', ':open takes an address, such as :open /orders.')) : this.open(asked.words[0]);
      case 'back':
        if (this.talk !== undefined) {
          this.talk = undefined;
          this.setPrompt();
          return this.draw();
        }
        return this.behind.length === 0 ? this.edges.say(this.style('refusal', 'There is nothing to go back to.')) : this.open(this.behind.pop() as string, false);
      case 'redraw':
        return this.draw();
      case 'help':
        return this.edges.say(helpText(this.reader.tree, this.style));
      case 'quit':
        this.running = false;
        return;
      default:
        return this.edges.say(this.style('refusal', `The terminal has no :${asked.own}. :help lists what it has.`));
    }
  }
}
