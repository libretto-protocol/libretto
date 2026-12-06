import { isObject } from '../src/json.ts';
import { actionAt } from '../src/path.ts';
import { callOf, toolsOf } from '../src/tools.ts';
import type { ActAnswer, JsonGroup, Path, ReadAnswer } from '../src/types.ts';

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
const read = ({ address, answer }: Scene) => ({ address, ...answer });
const invalid = (sentence: string) => refusal(sentence, 'invalid');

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
    return page.act(path, input, answer.version);
  }

  const fixed: Tool[] = [
    {
      name: 'read', title: 'Read this scene',
      description: 'Read the scene currently shown in this tab.',
      inputSchema: { type: 'object', additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async () => read(page.scene()),
    },
    {
      name: 'open', title: 'Open a scene',
      description: 'Follow a scene address in this tab.',
      inputSchema: { type: 'object', properties: { address: { type: 'string' } }, required: ['address'] },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async input => isObject(input) && typeof input.address === 'string' && input.address.startsWith('/')
        ? read(await page.open(input.address)) : invalid('Give a scene address starting with /.'),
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
