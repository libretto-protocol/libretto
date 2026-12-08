/**
 * The presenter connected to an app: `mount(element, app, context, {presenter})` watches a scene, draws it with `present`, and
 * takes its actions through the app. The address is the page's hash (`#/increment`), so a link moves the page, and
 * back and forward work; `/` where the hash says none.
 *
 * Where the app cannot tell what others change (over HTTP), the scene is read again when the page is seen again.
 */
import { offerWebMcp } from './webmcp.ts';
import type { Libretto } from '../src/libretto.ts';
import { wholeAnswers } from '../src/whole.ts';
import type { JsonGroup, ReadAnswer } from '../src/types.ts';
import { h, present, type Face, type Presenter, type Renderer } from './present.ts';

export type MountOptions = {
  /** What draws each kind and named part: `webPresenter`, or a presenter of one's own. */
  readonly presenter: Presenter;
  /** Renderers of whole scenes, by address: a scene drawn its own way. */
  readonly scenes?: { readonly [address: string]: Renderer };
  /** Offer the scene as tools where the browser implements WebMCP. */
  readonly webmcp?: boolean;
};

/** A mounted app: its scene follows the hash until `close`. */
export type Mounted = { readonly close: () => void };

export async function mount<Context>(element: HTMLElement, app: Pick<Libretto<Context>, 'watch' | 'act' | 'read' | 'changed'>, context: Context, options: MountOptions): Promise<Mounted> {
  if (options?.presenter === undefined) throw new Error('Give a presenter, such as webPresenter.');
  const addressNow = (): string => location.hash.slice(1) || '/';
  let address = addressNow();
  let face: Face | undefined;
  let stop: (() => void) | undefined;

  let generation = 0;
  let last: ReadAnswer | undefined;
  const register = options.webmcp ? offerWebMcp(element.ownerDocument, {
    scene: () => ({ address, answer: last }),
    open: async next => {
      if (next !== address) {
        location.hash = next;
        await open();
      }
      return { address, answer: last };
    },
    act: async (path, input, at) => {
      const answer = await app.act(context, { address, path, input, at });
      if (answer.taken && typeof answer.moved === 'string') location.hash = answer.moved;
      return answer;
    },
  }) : undefined;

  const shown = (answer: ReadAnswer): void => {
    const said = answer as ReadAnswer & JsonGroup;
    last = answer;
    register?.update(isTree(said.tree) ? said.tree : undefined);
    if (typeof said.moved === 'string') return void (location.hash = said.moved);
    if (!isTree(said.tree)) {
      face?.destroy();
      face = undefined;
      element.replaceChildren(h('p', { 'data-kind': 'refusal' }, typeof said.sentence === 'string' ? said.sentence : 'This scene cannot be read.'));
      return;
    }
    if (face !== undefined) return face.replace(said.tree);
    const root = options.scenes?.[address];
    face = present(element, said.tree, {
      // An action that takes the seat elsewhere moves the page there.
      act: async (path, input) => {
        const answer = await app.act(context, { address, path, ...(input === undefined ? {} : { input }) });
        if (answer.taken && typeof answer.moved === 'string') location.hash = answer.moved;
        return answer;
      },
      presenter: options.presenter,
      ...(root === undefined ? {} : { root }),
    });
  };

  const open = async (): Promise<void> => {
    const current = ++generation;
    stop?.();
    face?.destroy();
    face = undefined;
    address = addressNow();
    last = undefined;
    register?.update(undefined);
    const off = await app.watch(context, { address }, wholeAnswers(app.read, context, address, answer => {
      if (current === generation) shown(answer);
    }));
    if (current === generation) stop = off;
    else off();
  };

  const onHash = (): void => { if (addressNow() !== address) void open(); };
  const onSeen = (): void => { if (document.visibilityState === 'visible') void app.changed(); };
  window.addEventListener('hashchange', onHash);
  document.addEventListener('visibilitychange', onSeen);
  window.addEventListener('focus', onSeen);
  await open();

  return {
    close() {
      window.removeEventListener('hashchange', onHash);
      document.removeEventListener('visibilitychange', onSeen);
      window.removeEventListener('focus', onSeen);
      ++generation;
      register?.close();
      stop?.();
      face?.destroy();
    },
  };
}

const isTree = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);
