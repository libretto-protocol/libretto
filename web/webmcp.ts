import { isObject } from '../src/json.ts';
import { actionAt, at, children } from '../src/path.ts';
import { callOf, toolsOf } from '../src/tools.ts';
import type { ActAnswer, Json, JsonGroup, Path, ReadAnswer, ViewOf } from '../src/types.ts';
import { view, viewProblem, viewed } from '../src/view.ts';

type Scene = { address: string; answer: ReadAnswer | undefined };
type Page = {
  scene(): Scene;
  open(address: string): Promise<Scene>;
  act(path: Path, input: JsonGroup, at: string): Promise<ActAnswer>;
};
type Tool = {
  name: string;
  title?: string;
  description: string;
  inputSchema: object;
  annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean; consequentialHint?: boolean };
  execute(input: unknown): Promise<unknown>;
};
type ModelDocument = Document & { modelContext?: {
  registerTool(tool: Tool, options: { signal: AbortSignal }): Promise<void>;
} };

const refusal = (sentence: string, code: string) => ({ taken: false, sentence, code });
const invalid = (sentence: string) => refusal(sentence, 'invalid');

/** How many of a long list's last rows a read gives where the agent says no `last`, as over MCP (bindings/mcp.md 5.1). */
const LAST = 30;
/** The most characters one answer holds, as over MCP. */
const MOST = 40000;

/** The sizes of what a node holds, for an agent that has to choose a part to read. */
function sizes(node: Json, part: Path): string {
  const said: string[] = [];
  for (const [step, child] of children(node)) {
    said.push(`${JSON.stringify([...part, step])} (${JSON.stringify(child).length} characters)`);
    if (said.length === 20) break;
  }
  return said.join(', ');
}

/**
 * The scene the page shows, as the agent asked for it (spec 6.6): one part, and long lists by their last rows, the
 * last 30 where it gives no `last`. An answer longer than MOST is refused as `large`, naming what the scene holds.
 */
function read({ address, answer }: Scene, given: unknown): object {
  const asked = isObject(given) ? given as ViewOf : {};
  const of: ViewOf = { ...(asked.part === undefined ? {} : { part: asked.part }), last: asked.last ?? LAST };
  const problem = viewProblem(of);
  if (problem !== undefined) return { sentence: problem, code: 'invalid' };
  if (!answer || !('tree' in answer)) return { address, ...answer };
  const made = view(answer.tree, of);
  if (!made.ok) return { sentence: made.sentence, code: 'gone' };
  const shown = { address, ...answer, tree: made.value.tree, ...viewed(of, made.value) };
  const size = JSON.stringify(shown).length;
  if (size <= MOST) return shown;
  const node = at(answer.tree, of.part ?? []);
  const held = node === undefined ? '' : sizes(node, of.part ?? []);
  return { sentence: `The scene is ${size} characters as asked for, and one answer holds at most ${MOST}. Read less of it: give a smaller "last", or read one part by giving "part".${held === '' ? '' : ` It holds ${held}.`}`, code: 'large' };
}

/** What `read` and `open` take beside an address: a part, and how many last rows. */
const viewArguments = {
  part: { type: 'array', items: { type: 'string' }, description: 'A path to one part of the scene, such as ["desk"]. The answer holds that part only.' },
  last: { type: 'integer', minimum: 1, description: `How many of a long list's last rows to give. ${LAST} where it is not given; "cut" says how many a list has.` },
};

/** An act's answer, without its changes where they are more than one answer holds: the action was taken all the same. */
function fitted(answer: ActAnswer): ActAnswer {
  if (answer.taken !== true || answer.changes === undefined || JSON.stringify(answer).length <= MOST) return answer;
  const { changes: _changes, since: _since, part: _part, cut: _cut, ...rest } = answer;
  return rest;
}

export function offerWebMcp(document: Document, page: Page): {
  update(tree: JsonGroup | undefined): void; close(): void;
} | undefined {
  const model = (document as ModelDocument).modelContext;
  if (!model) return undefined;
  const registered = new Map<string, { sign: string; controller: AbortController }>();

  function register(tool: Tool, sign: string): void {
    const old = registered.get(tool.name);
    if (old?.sign === sign) return;
    old?.controller.abort();
    const controller = new AbortController();
    registered.set(tool.name, { sign, controller });
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      return model!.registerTool({ ...tool, execute: async input => controller.signal.aborted
        ? refusal('This tool is no longer offered.', 'gone') : tool.execute(input) }, { signal: controller.signal });
    }).catch(error => {
      if (registered.get(tool.name)?.controller !== controller) return;
      registered.delete(tool.name);
      console.error('Could not register WebMCP tool ' + tool.name, error);
    });
  }

  async function act(path: Path, input: JsonGroup): Promise<ActAnswer> {
    const { answer } = page.scene();
    if (!answer || !('tree' in answer)) return refusal('There is no open scene.', 'gone');
    const action = actionAt(answer.tree, path);
    if (!action) return refusal('There is no action at that path.', 'gone');
    if (action.effect === 'destroy' && !document.defaultView?.confirm('Allow the WebMCP tool to take this action?')) {
      return refusal('The action was declined.', 'declined');
    }
    return fitted(await page.act(path, input, answer.version));
  }

  const fixed: Tool[] = [
    {
      name: 'read', title: 'Read this scene',
      description: `Read the scene currently shown in this tab. A long list is given by its last ${LAST} rows, and "cut" says how many it has. Give "last" for more, or "part" to read one part of a large scene.`,
      inputSchema: { type: 'object', properties: viewArguments, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async input => read(page.scene(), input),
    },
    {
      name: 'open', title: 'Open a scene',
      description: 'Follow a scene address in this tab.',
      inputSchema: { type: 'object', properties: { address: { type: 'string' }, ...viewArguments }, required: ['address'] },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async input => isObject(input) && typeof input.address === 'string' && input.address.startsWith('/')
        ? read(await page.open(input.address), input) : invalid('Give a scene address starting with /.'),
    },
    {
      name: 'act', title: 'Take an action by path',
      description: 'Take an action in the current scene using its path, including row IDs where present.',
      inputSchema: { type: 'object', properties: {
        path: { type: 'array', items: { type: 'string' } }, input: { type: 'object' },
      }, required: ['path'] },
      annotations: { consequentialHint: true, untrustedContentHint: true },
      execute: async input => isObject(input) && Array.isArray(input.path) &&
        input.path.every(step => typeof step === 'string') && (input.input === undefined || isObject(input.input))
        ? act(input.path as string[], input.input ?? {}) : invalid('Give a path of strings and optional arguments as an object.'),
    },
  ];
  const names = fixed.map(tool => tool.name);
  for (const tool of fixed) register(tool, tool.name);
  return {
    update(tree) {
      const next = tree ? toolsOf(tree, { longest: 128, dot: true }, names).tools : [];
      const keep = new Set([...names, ...next.map(tool => tool.name)]);
      for (const [name, entry] of registered) {
        if (keep.has(name)) continue;
        entry.controller.abort();
        registered.delete(name);
      }
      for (const tool of next) {
        const { name, title, description, inputSchema, effect } = tool;
        register({
          name, title, description, inputSchema,
          annotations: { readOnlyHint: effect === 'read', consequentialHint: effect === 'destroy', untrustedContentHint: true },
          execute: async input => {
            const call = isObject(input) ? callOf(tool, input) : undefined;
            return call ? act(call.path, call.input) : invalid('Give the required row IDs and action arguments.');
          },
        }, JSON.stringify([page.scene().address, tool]));
      }
    },
    close() {
      for (const entry of registered.values()) entry.controller.abort();
      registered.clear();
    },
  };
}
