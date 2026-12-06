'use client';

import { useEffect, useState } from 'react';

type Report = (sentence: string | undefined) => void;
type Subscription = { interval: number; report: Report };
type Polling = { follow(subscription: Subscription): () => void };
const polling = new WeakMap<object, Polling>();

/** One refresh loop per app, even where several scenes are mounted. */
function followRefresh(
  app: object, changed: () => Promise<void>, interval: number, report: Report,
): () => void {
  let loop = polling.get(app);
  if (loop === undefined) {
    const subscriptions = new Set<Subscription>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;

    function schedule(): void {
      clearTimeout(timer);
      if (running) return;
      if (subscriptions.size === 0) {
        polling.delete(app);
        return;
      }
      const delay = Math.min(...Array.from(subscriptions, each => each.interval));
      timer = setTimeout(() => { void refresh(); }, Math.min(delay, 2_147_483_647));
    }

    async function refresh(): Promise<void> {
      running = true;
      try {
        if (!document.hidden) {
          await changed();
          for (const each of subscriptions) each.report(undefined);
        }
      } catch (error) {
        const sentence = error instanceof Error ? error.message : String(error);
        for (const each of subscriptions) each.report(sentence);
      } finally {
        running = false;
        schedule();
      }
    }

    loop = {
      follow(subscription) {
        subscriptions.add(subscription);
        schedule();
        return () => {
          subscriptions.delete(subscription);
          schedule();
        };
      },
    };
    polling.set(app, loop);
  }

  return loop.follow({ interval, report });
}

export function useSceneRefresh(
  app: { changed?(): Promise<void> }, refreshInterval: number | undefined,
): string | undefined {
  const [refreshError, setRefreshError] = useState<string>();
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
  return refreshError;
}
