import { libretto } from '../src/index.ts';
import { httpConnection, remoteOf, type Post } from '../src/remote.ts';

function display(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value;
  if (value instanceof Error) return String(value);
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === 'function') return '[Function]';
    if (typeof item === 'bigint') return String(item) + 'n';
    if (item !== null && typeof item === 'object') {
      if (seen.has(item)) return '[Circular]';
      seen.add(item);
    }
    return item;
  }, 2) ?? String(value);
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as
  new (scope: string, body: string) => (scope: Record<string, unknown>) => Promise<unknown>;

function evaluate(scope: Record<string, unknown>, command: string): Promise<unknown> {
  const definition = /^(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=\s*([\s\S]+)$/.exec(command);
  if (definition) {
    const [, name, expression] = definition;
    return evaluate(scope, expression!).then(value => { scope[name!] = value; });
  }
  let run;
  try {
    run = new AsyncFunction('scope', 'with (scope) { return (' + command.replace(/;\s*$/, '') + '\n); }');
  } catch {
    run = new AsyncFunction('scope', 'with (scope) { ' + command + '\n}');
  }
  return run(scope);
}

globalThis.addEventListener('message', async (event: MessageEvent) => {
  const port = event.ports[0]!;
  const mode = event.data as 'protocol' | 'objects';
  const pending = new Map<number, (data: { status: number; text: string; error?: string }) => void>();
  let sequence = 0;
  const post: Post = (_url, { body }) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, data => {
      if (data.error) reject(new Error(data.error));
      else resolve({ status: data.status, text: async () => data.text });
    });
    port.postMessage({ type: 'post', id, body });
  });
  const output = (type: string, text = '') => port.postMessage({ type, text });
  const scope: Record<string, unknown> = Object.assign(Object.create(null), {
    console: { log: (...values: unknown[]) => output('output', values.map(display).join(' ')) },
  });

  port.onmessage = async ({ data }) => {
    if (data.type === 'reply') {
      const reply = pending.get(data.id);
      pending.delete(data.id);
      reply?.(data);
      return;
    }
    if (data.type !== 'run') return;
    try {
      output('output', display(await evaluate(scope, data.command)));
    } catch (error) {
      output('output', String(error));
    } finally {
      output('ready');
    }
  };

  try {
    const app = await libretto(await remoteOf(httpConnection<void>('Showcase', undefined, post)));
    const context = undefined;
    const objects = app.toObjects();
    scope.app = mode === 'objects'
      ? Object.assign(Object.fromEntries(app.scenes.map(({ name }) =>
        [name, (params?: Parameters<typeof objects[string]>[1]) => objects[name]!(context, params)])), {
        $open: (address: string) => objects.$open(address, context),
      })
      : {
        read: (request: Parameters<typeof app.read>[1]) => app.read(context, request),
        act: (request: Parameters<typeof app.act>[1]) => app.act(context, request),
        check: (request: Parameters<typeof app.check>[1]) => app.check(context, request),
        watch: (request: Parameters<typeof app.watch>[1], watcher: Parameters<typeof app.watch>[2]) =>
          app.watch(context, request, watcher),
        changed: app.changed, scenes: app.scenes, shape: app.shape,
      };
    output('ready');
  } catch (error) {
    output('output', String(error));
  }
}, { once: true });
