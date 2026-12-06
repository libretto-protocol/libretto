'use client';

import { useEffect, useState } from 'react';
import { followRefresh } from './refresh.ts';
import { apply } from '../src/apply.ts';
import type { Libretto } from '../src/libretto.ts';
import type { ActAnswer, Json, JsonGroup, Path, ReadAnswer, Whole } from '../src/types.ts';

type SceneApp<Context> = Pick<Libretto<Context>, 'watch' | 'act'>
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

  const [refreshError, setRefreshError] = useState<string>();
  const { refreshInterval } = options;
  useEffect(() => {
    setRefreshError(undefined);
    if (refreshInterval === undefined || !Number.isFinite(refreshInterval) || refreshInterval <= 0) return;
    const changed = app.changed?.bind(app);
    if (changed === undefined) {
      setRefreshError('Refreshing scenes requires app.changed().');
      return;
    }
    return followRefresh(app, changed, refreshInterval, setRefreshError);
  }, [app, refreshInterval]);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    let whole: Whole | undefined;
    const show = (state: SceneState): void => {
      if (active) setSeen({ app, context, address, state });
    };
    show({ status: 'loading' });

    const receive = (answer: ReadAnswer): void => {
      if (!active) return;
      if ('moved' in answer || 'sentence' in answer) {
        whole = undefined;
        show('moved' in answer
          ? { status: 'moved', to: answer.moved }
          : { status: 'error', sentence: answer.sentence });
        return;
      }
      if ('tree' in answer) whole = answer;
      else {
        if (whole?.version !== answer.since) {
          show({ status: 'error', sentence: 'The scene update has no matching version.' });
          return;
        }
        const next = apply(whole.tree, answer.changes);
        if (!next.ok) {
          show({ status: 'error', sentence: next.sentence });
          return;
        }
        whole = { version: answer.version, tree: next.value, ...(answer.busy ? { busy: true } : {}) };
      }
      show({ status: 'ready', tree: whole.tree, version: whole.version, busy: whole.busy === true });
    };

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
