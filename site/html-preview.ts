/**
 * Client shell for the static showcase's Server-rendered HTML preview frame: renders HTML pages from the in-browser
 * `browserHtmlHandler` and forwards link clicks and form POSTs through it, following 303 redirects and Refresh headers.
 */
import { showcaseHost } from './runtime.ts';

const main = document.querySelector<HTMLElement>('main')!;
const status = document.querySelector<HTMLElement>('#error')!;
const requested = new URLSearchParams(location.search).get('app');
const name = requested === 'order' || requested === 'mail' ? requested : 'counter';
const base = `/showcase/${name}/html`;
const initialAddress = location.hash.slice(1) || '/';
let currentPath = base + (initialAddress === '/' ? '' : initialAddress);
let refreshTimer: number | undefined;

function clearRefresh(): void {
  if (refreshTimer !== undefined) {
    window.clearTimeout(refreshTimer);
    refreshTimer = undefined;
  }
}

async function navigate(path: string, init?: RequestInit, depth = 0): Promise<void> {
  clearRefresh();
  const host = showcaseHost();
  if (!host) {
    status.textContent = 'The showcase runtime is unavailable.';
    status.hidden = false;
    return;
  }
  try {
    const response = await host.fetch(path, init);
    if (response.status >= 300 && response.status < 400) {
      const locationHeader = response.headers.get('location');
      if (locationHeader && depth < 10) return navigate(locationHeader, undefined, depth + 1);
    }
    const html = await response.text();
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const rendered = parsed.querySelector('main');
    main.innerHTML = rendered ? rendered.innerHTML : html;
    if (parsed.title) document.title = parsed.title;
    currentPath = path;
    status.hidden = true;
    const refresh = response.headers.get('refresh');
    if (refresh) {
      const seconds = Number(refresh.split(';')[0]?.trim());
      if (Number.isFinite(seconds) && seconds >= 0) {
        refreshTimer = window.setTimeout(() => { void navigate(currentPath); }, Math.max(100, seconds * 1000));
      }
    }
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : String(error);
    status.hidden = false;
  }
}

main.addEventListener('click', event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const link = target.closest('a[href]');
  if (!link) return;
  const href = link.getAttribute('href');
  if (!href || !href.startsWith(base)) return;
  event.preventDefault();
  void navigate(href);
});

main.addEventListener('submit', event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  const action = form.getAttribute('action') || currentPath;
  const params = new URLSearchParams();
  for (const [key, value] of new FormData(form).entries()) {
    if (typeof value === 'string') params.append(key, value);
  }
  void navigate(action, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
});

window.addEventListener('pagehide', clearRefresh, { once: true });
void navigate(currentPath);
