import { setTimeout as delay } from 'node:timers/promises';
import { isObject } from '../src/json.ts';
import { messagesOf } from '../src/conversations.ts';
import { readFile } from 'node:fs/promises';
import { addressSteps, routesOf, splitAddress } from '../src/addresses.ts';
import { actionAt, at } from '../src/path.ts';
import { pathOf, type HTTPHandler, type HTTPRequest, type HTTPResponse } from '../src/resources.ts';
import type { Protocol } from '../src/scenes.ts';
import type { JsonGroup, Path, Refusal, Whole } from '../src/types.ts';
import { HTMLFormMemory, recalled, remember } from './html-form-memory.ts';
import { escapeHTML, formInput, htmlPage, type HTMLPresenter, type HTMLScene, type Submission } from './html-presenter.ts';

export { htmlPresenter, type HTMLAt, type HTMLPage, type HTMLPresenter, type HTMLRenderer, type HTMLScene } from './html-presenter.ts';

export type HTMLOptions = {
  /** What draws each kind and named part: `htmlPresenter`, or a presenter of one's own. */
  readonly presenter: HTMLPresenter;
  /** Whole scenes drawn their own way, by scene name, each returning a trusted HTML fragment. */
  readonly scenes?: Readonly<Record<string, HTMLScene>>;
};
export type HTML = { readonly binding: 'html'; readonly options: HTMLOptions };
export const html = (options: HTMLOptions): HTML => {
  if (options?.presenter === undefined) throw new Error('Give a presenter, such as htmlPresenter.');
  return { binding: 'html', options };
};

const cssPath = '/.libretto/presenter.css';
const styles = new URL('../web/libretto.css', import.meta.url);
const statusOf = (r: Refusal) => {
  switch (r.code) {
    case 'gone': return 404;
    case 'forbidden': return 403;
    case 'off': return 409;
    case 'stale': return 412;
    default: return 422;
  }
};

/** Native browser form submissions carry an Origin or same-origin fetch metadata. */
function sameOrigin(request: HTTPRequest): boolean {
  const headers = request.headers ?? {};
  if (headers['sec-fetch-site'] === 'cross-site' || headers['sec-fetch-site'] === 'same-site') return false;
  const source = headers.origin ?? headers.referer;
  if (source === undefined) return headers['sec-fetch-site'] === 'same-origin';
  if (typeof source !== 'string' || typeof headers.host !== 'string') return false;
  try {
    const url = new URL(source);
    return ['http:', 'https:'].includes(url.protocol) && url.host === headers.host.toLowerCase();
  } catch { return false; }
}

export function htmlHandler<Context>(protocol: Protocol<Context>, options: HTMLOptions, mount = ''): HTTPHandler<Context> {
  const base = pathOf(mount);
  const routes = routesOf(protocol.scenes);
  const memory = new HTMLFormMemory();
  // An address's query is the app's (decision 39) and goes with it; `conversation` is this binding's own.
  const href = (address: string): string | undefined => {
    const split = splitAddress(address);
    const steps = split && addressSteps(split.path);
    if (!steps || steps.some(step => !step || step === '.' || step === '..' || /[\\/\x00-\x1f\x7f]/.test(step))) {
      return undefined;
    }
    const query = new URLSearchParams(split!.query.map(([name, value]) => [name, value])).toString();
    return ((base + (steps.length ? '/' + steps.map(encodeURIComponent).join('/') : '')) || '/') + (query ? '?' + query : '');
  };
  const document = (status: number, title: string, body: string): HTTPResponse => [status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' https: http: data:; form-action 'self'; base-uri 'none'; frame-ancestors 'self'",
    'x-content-type-options': 'nosniff',
  }, '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escapeHTML(title) + '</title><link rel="stylesheet" href="' + escapeHTML(base + cssPath) + '"></head><body><main data-kind="scene">' + body + '</main></body></html>'];
  const problem = (status: number, text: string) => document(status, 'Libretto', '<p data-kind="refusal">' + escapeHTML(text) + '</p>');
  const redirect = (address: string, conversation?: Path): HTTPResponse => {
    const location = href(address);
    const asked = conversation ? (location?.includes('?') ? '&' : '?') + 'conversation=' + encodeURIComponent(JSON.stringify(conversation)) : '';
    return location ? [303, { location: location + asked, 'cache-control': 'no-store' }, ''] : problem(502, 'The app returned an invalid scene address.');
  };

  return async (context, req) => {
    const full = req.path.split('?')[0]!;
    if (base && full !== base && !full.startsWith(base + '/')) return undefined;
    const local = full.slice(base.length) || '/';
    if (local === cssPath && req.method === 'GET') return [200, { 'content-type': 'text/css; charset=utf-8' }, await readFile(styles, 'utf8')];
    const steps = addressSteps(local);
    const found = steps && routes.match(steps, true);
    if (!steps || steps.some(step => !step || step === '.' || step === '..' || /[\\/\x00-\x1f\x7f]/.test(step))) return undefined;
    // The scene's address is the path with the request's query, all but `conversation`.
    const asked = new URLSearchParams(req.path.slice(full.length));
    asked.delete('conversation');
    const address = '/' + steps.map(encodeURIComponent).join('/') + (asked.size > 0 ? '?' + asked.toString() : '');
    if (req.method !== 'GET' && req.method !== 'POST') return [405, { allow: 'GET, POST' }, ''];
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return problem(403, 'Submit the form from its own origin.');
      if (String(req.headers?.['content-type']).split(';')[0]!.trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
        return problem(415, 'Submit URL-encoded form fields.');
      }
    }
    const scene = await protocol.read(context, { address });
    if ('moved' in scene) return redirect(scene.moved);
    if ('sentence' in scene) return problem(statusOf(scene), scene.sentence);
    if (!('tree' in scene)) throw new Error('A full read must give the scene tree.');

    const { forms, cookie } = memory.browser(req, base);
    const withCookie = (response: HTTPResponse): HTTPResponse => cookie
      ? [response[0], { ...response[1], 'set-cookie': cookie }, response[2]] : response;
    const show = async (whole: Whole, sent?: Submission): Promise<HTTPResponse> => {
      const page = htmlPage(address, whole, href, sent, (path, schema) => recalled(forms, address, path, schema), options.presenter);
      const name = found?.scene.name;
      const own = name && options.scenes && Object.hasOwn(options.scenes, name) ? options.scenes[name] : undefined;
      const content = own ? await own(page) : page.render();
      return withCookie(document(sent ? statusOf(sent.refusal) : 200, name ?? 'Libretto',
        (sent ? '<p data-kind="refusal">' + escapeHTML(sent.refusal.sentence) + '</p>' : '') + content));
    };
    if (req.method === 'GET') {
      const chosen = new URLSearchParams(req.path.slice(full.length)).get('conversation');
      if (!chosen) return show(scene);
      let path: unknown;
      try { path = JSON.parse(chosen); } catch { return problem(400, 'Invalid conversation path.'); }
      if (!Array.isArray(path) || !path.length || !path.every(step => typeof step === 'string')) return problem(400, 'Invalid conversation path.');
      let current = scene;
      const until = Date.now() + 2400;
      for (;;) {
        const conversation = at(current.tree, path);
        if (!isObject(conversation) || conversation.$ !== 'conversation' || !messagesOf(conversation).some(message => message.status === 'writing')) return show(current);
        if (Date.now() >= until) {
          const [status, headers, body] = document(200, 'Waiting for a reply', '<p>The reply is being written…</p><a href="' + escapeHTML(href(address)!) + '">Open scene</a>');
          return withCookie([status, { ...headers, refresh: '1' }, body]);
        }
        await delay(200);
        const next = await protocol.read(context, { address });
        if ('moved' in next) return redirect(next.moved);
        if ('sentence' in next) return problem(statusOf(next), next.sentence);
        if (!('tree' in next)) throw new Error('A full read must give the scene tree.');
        current = next;
      }
    }

    const fields = new URLSearchParams(req.body);
    if (fields.getAll('action').length !== 1 || fields.getAll('at').length !== 1) return problem(400, 'The form needs its action and version.');
    let path: unknown;
    try { path = JSON.parse(fields.get('action')!); } catch { return problem(400, 'Invalid action path.'); }
    if (!Array.isArray(path) || !path.length || !path.every(step => typeof step === 'string')) return problem(400, 'Invalid action path.');
    const version = fields.get('at')!;
    if (version !== scene.version) return show(scene, { path, fields, refusal: { code: 'stale', sentence: 'The scene has changed. Review it and submit again.' } });
    const action = actionAt(scene.tree, path);
    if (!action) return problem(404, 'There is no such action in this scene.');
    let input: JsonGroup;
    try { input = formInput(action, fields); }
    catch (error) { return show(scene, { path, fields, refusal: { code: 'invalid', sentence: error instanceof Error ? error.message : String(error) } }); }
    const answer = await protocol.act(context, { address, path, at: version, input });
    if (answer.taken) {
      const parent = path.slice(0, -1);
      const conversation = at(scene.tree, parent);
      if (path.at(-1) === '$say' && isObject(conversation) && conversation.$ === 'conversation') {
        return withCookie(redirect(answer.moved ?? address, answer.moved ? undefined : parent));
      }
      remember(forms, address, path, action.input, input);
      return withCookie(redirect(answer.moved ?? address));
    }
    const current = await protocol.read(context, { address });
    if ('moved' in current) return redirect(current.moved);
    if ('sentence' in current) return problem(statusOf(current), current.sentence);
    return show('tree' in current ? current : scene, { path, fields, refusal: answer });
  };
}
