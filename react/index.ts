'use client';

import { useEffect, useState } from 'react';
import { useSceneRefresh } from './refresh.ts';
import { wholeAnswers } from '../src/whole.ts';
import type { Libretto } from '../src/libretto.ts';
import type { ActAnswer, Json, JsonGroup, Path } from '../src/types.ts';

type SceneApp<Context> = Pick<Libretto<Context>, 'watch' | 'act' | 'read'>
  & Partial<Pick<Libretto<Context>, 'changed'>>;

export type SceneOptions = {
  /** Refresh watches while visible, in milliseconds. Omit to leave scheduling to the app. */
  readonly refreshInterval?: number;
};
type SceneState =
  | { status: 'loading' }
  | { status: 'ready'; tree: JsonGroup; version: string; busy: boolean }
  | { status: 'moved'; to: string }
  | { status: 'error'; sentence: string };

export type Scene = SceneState & {
  readonly refreshError?: string;
  act(path: Path, input?: Json): Promise<ActAnswer>;
};

/** Follows an address while mounted. Keep app and context stable between renders. */
export function useScene<Context>(
  app: SceneApp<Context>, context: Context, address: string, options: SceneOptions = {},
): Scene {
  const [seen, setSeen] = useState<{
    app: SceneApp<Context>; context: Context; address: string; state: SceneState;
  }>();

  const refreshError = useSceneRefresh(app, options.refreshInterval);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    const show = (state: SceneState): void => {
      if (active) setSeen({ app, context, address, state });
    };
    show({ status: 'loading' });

    const receive = wholeAnswers(app.read, context, address, answer => {
      if (!active) return;
      if ('moved' in answer) return show({ status: 'moved', to: answer.moved });
      if ('sentence' in answer) return show({ status: 'error', sentence: answer.sentence });
      show({ status: 'ready', tree: answer.tree, version: answer.version, busy: answer.busy === true });
    });

    void (async () => {
      try {
        const unsubscribe = await app.watch(context, { address }, receive);
        if (active) stop = unsubscribe;
        else unsubscribe();
      } catch (error) {
        show({ status: 'error', sentence: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => {
      active = false;
      stop?.();
    };
  }, [app, context, address]);

  return {
    ...(seen?.app === app && Object.is(seen.context, context) && seen.address === address
      ? seen.state : { status: 'loading' }),
    ...(refreshError === undefined ? {} : { refreshError }),
    act: (path, input) => app.act(context, { address, path, ...(input === undefined ? {} : { input }) }),
  };
}

export { useObjectScene, type OpenScene } from './objects.ts';
