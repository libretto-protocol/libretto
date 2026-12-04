/**
 * The binding for WebMCP (bindings/webmcp.md): while the face shows a scene, the page offers the scene's actions to
 * an agent in the browser as tools, each registered with `document.modelContext`, and takes them back as the scene
 * changes. Three tools are always there: `read`, the scene as it is now; `open`, another scene; and `act`, an action
 * by its path, for one that has no tool of its own.
 *
 * A tool's answer is the protocol's own answer as a value, a refusal included, so that an agent reads the app's
 * sentence; a tool rejects only where the page itself failed. The draft this follows is a Community Group draft of
 * 3 December 2026, not a standard, and a browser without it is left alone.
 */
import { toolsOf, callOf, type ToolOf } from '../src/tools.ts';
import type { Json, JsonGroup, Path } from '../src/types.ts';

/** What the page lends the binding: the scene it shows, and how to act, open and read in it. */
export type Page = {
  readonly address: () => string;
  readonly tree: () => JsonGroup | undefined;
  readonly version: () => string | undefined;
  readonly act: (path: Path, input: JsonGroup, destroy: boolean) => Promise<Json>;
  readonly open: (address: string) => Promise<Json>;
};

/** The part of the draft's interface the binding uses. */
type ModelContext = {
  registerTool(tool: {
    name: string;
    title?: string;
    description: string;
    inputSchema?: object;
    execute: (input: { [name: string]: unknown }) => Promise<unknown>;
    annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean; consequentialHint?: boolean };
  }, options?: { signal?: AbortSignal }): Promise<undefined>;
};

const context = (): ModelContext | undefined => (document as unknown as { modelContext?: ModelContext }).modelContext;

/** WebMCP's rule for a name: 1 to 128 of ASCII letters, digits, `_`, `-` and `.`. */
const RULE = { longest: 128, dot: true } as const;

/** The tools registered now, each with what it was registered as and how to take it back. */
const registered = new Map<string, { readonly sign: string; readonly controller: AbortController }>();

function register(name: string, sign: string, tool: Parameters<ModelContext['registerTool']>[0]): void {
  const was = registered.get(name);
  if (was?.sign === sign) return;
  was?.controller.abort();
  const controller = new AbortController();
  registered.set(name, { sign, controller });
  // A refusal of the browser's, such as a name it will not take, leaves that one tool out and the rest in.
  context()?.registerTool(tool, { signal: controller.signal }).catch(() => {
    if (registered.get(name)?.controller === controller) registered.delete(name);
  });
}

/** The page's three tools of its own, the same in every scene. */
function fixed(page: Page): void {
  register('read', 'read', {
    name: 'read',
    title: 'Read this page',
    description: 'The scene this page shows, as one JSON tree of what is so and what can be done: {"address", "version", "tree"}. In the tree, an object with "$": "action" is something you can do, with "off" saying why it cannot be done now; an object with "$": "link" leads to another scene, opened with the tool "open".',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    execute: async () => ({ address: page.address(), version: page.version() ?? null, tree: page.tree() ?? null }),
    // What other people wrote in the app is in the tree, so an agent is told that it is not the page's own word.
    annotations: { readOnlyHint: true, untrustedContentHint: true },
  });
  register('open', 'open', {
    name: 'open',
    title: 'Open another scene',
    description: 'Opens the scene at an address, such as a link\'s "to", in this page, and answers with it as "read" does.',
    inputSchema: { type: 'object', properties: { address: { type: 'string', description: 'The address, starting with "/".' } }, required: ['address'] },
    execute: async input => typeof input.address === 'string' && input.address.startsWith('/') ? page.open(input.address) : { sentence: 'Give "address": a string that starts with "/".', code: 'invalid' },
    annotations: { readOnlyHint: true, untrustedContentHint: true },
  });
  register('act', 'act', {
    name: 'act',
    title: 'Do an action by its path',
    description: 'Does an action of this scene named by its path in the tree, a row by its "id", such as ["items", "b7", "remove"]. Most actions also have a tool of their own; this is for one that does not.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'array', items: { type: 'string' } }, input: { type: 'object', description: 'The action\'s arguments, as its "input" schema says.' } },
      required: ['path'],
    },
    execute: async input => Array.isArray(input.path) && input.path.every(step => typeof step === 'string') ? page.act(input.path as string[], (input.input ?? {}) as JsonGroup, false) : { taken: false, sentence: 'Give "path": a list of strings.', code: 'invalid' },
    annotations: { consequentialHint: true },
  });
}

/** A tool for one action of the scene. */
function actionTool(page: Page, tool: ToolOf): void {
  register(tool.name, JSON.stringify([tool.title, tool.description, tool.inputSchema, tool.effect ?? null, tool.steps]), {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    execute: async input => {
      const call = callOf(tool, input as JsonGroup);
      if (call === undefined) return { taken: false, sentence: 'Give the id of each row on the way, as the schema\'s "_id" arguments say.', code: 'invalid' };
      return page.act(call.path, call.input, tool.effect === 'destroy');
    },
    annotations: tool.effect === 'read' ? { readOnlyHint: true } : { consequentialHint: tool.effect === 'destroy' },
  });
}

/**
 * Offers the scene the page shows now: called each time the page is drawn, `refused` where the page could not read it. A tool whose action is gone is taken back,
 * one that changed is registered again, and one that did not is left as it was. An action that is off keeps its tool,
 * and calling it is refused with the action's sentence.
 */
export function offer(page: Page, refused = false): void {
  if (context() === undefined) return;
  fixed(page);
  const tree = page.tree();
  // Between two trees, as while a difference that did not fit is read again whole, the tools stay as they were;
  // a scene that was refused offers none.
  if (tree === undefined && !refused) return;
  const tools = tree === undefined ? [] : toolsOf(tree, RULE).tools;
  const names = new Set(['read', 'open', 'act', ...tools.map(tool => tool.name)]);
  for (const [name, { controller }] of registered) if (!names.has(name)) {
    controller.abort();
    registered.delete(name);
  }
  for (const tool of tools) actionTool(page, tool);
}
