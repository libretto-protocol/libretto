'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { LiveScene, Objects } from '../src/objects.ts';
import type { SceneOptions } from './index.ts';
import { useSceneRefresh } from './refresh.ts';

export type OpenScene = () => Promise<LiveScene>;

type Selection = { readonly opener: OpenScene };
type Opened = {
  readonly selection: Selection;
  readonly scene?: LiveScene;
  readonly error?: string;
};

const emptySubscribe = () => () => {};
const emptyVersion = () => undefined;

/** Opens a live scene for this component. Pass a scene's link to open it next. */
export function useObjectScene<Context>(
  objects: Pick<Objects<Context>, '$protocol'>, initial: OpenScene, options: SceneOptions = {},
) {
  const [selection, setSelected] = useState<Selection>(() => ({ opener: initial }));
  const [opened, setOpened] = useState<Opened>();
  const refreshError = useSceneRefresh(objects.$protocol, options.refreshInterval);

  useEffect(() => {
    let active = true;
    let current: LiveScene | undefined;
    void (async () => {
      try {
        const scene = await selection.opener();
        if (active) {
          current = scene;
          setOpened({ selection, scene });
        } else {
          scene.$close();
        }
      } catch (error) {
        if (active) {
          setOpened({ selection, error: error instanceof Error ? error.message : String(error) });
        }
      }
    })();
    return () => {
      active = false;
      current?.$close();
    };
  }, [selection]);

  const result = opened?.selection === selection ? opened : undefined;
  const scene = result?.scene;
  useSyncExternalStore(
    scene?.$subscribe ?? emptySubscribe,
    scene === undefined ? emptyVersion : () => scene.$version,
    emptyVersion,
  );

  return {
    scene,
    error: result?.error ?? refreshError,
    open: (opener: OpenScene) => setSelected({ opener }),
  };
}
