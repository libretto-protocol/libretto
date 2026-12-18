/**
 * Shared bridge between the showcase page and its embedded preview frames. On the live Node server no host is
 * installed and every request goes over HTTP as usual; on a static host (such as GitHub Pages) the page installs an
 * in-browser runtime so every door runs against the same live scenes in memory.
 */
import type { Libretto } from '../src/libretto.ts';

export type ShowcaseHost = {
  readonly static: true;
  readonly fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  readonly connect: (app: string, door: string) => Promise<Libretto<unknown>>;
};

type ShowcaseWindow = Window & { __librettoShowcase?: ShowcaseHost };

export function showcaseHost(): ShowcaseHost | undefined {
  const own = window as ShowcaseWindow;
  if (own.__librettoShowcase) return own.__librettoShowcase;
  try {
    if (window.parent && window.parent !== window) {
      const parent = window.parent as ShowcaseWindow;
      if (parent.__librettoShowcase) return parent.__librettoShowcase;
    }
  } catch { /* ignore cross-origin parent */ }
  return undefined;
}

export function installShowcaseHost(host: ShowcaseHost): void {
  (window as ShowcaseWindow).__librettoShowcase = host;
}

export function showcaseFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const host = showcaseHost();
  return host ? host.fetch(input, init) : window.fetch(input, init);
}
