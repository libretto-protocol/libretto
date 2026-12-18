/**
 * Browser-safe HTML binding for the static showcase, built directly on `node/html-presenter.ts` with no Node imports.
 */
import { addressSteps, routesOf, splitAddress } from '../src/addresses.ts';
import { messagesOf } from '../src/conversations.ts';
import { isObject, same } from '../src/json.ts';
import { actionAt, at } from '../src/path.ts';
import { argumentsOf } from '../src/presenter.ts';
import { pathOf, type HTTPHandler, type HTTPResponse } from '../src/resources.ts';
import type { Protocol } from '../src/scenes.ts';
import type { Json, JsonGroup, Path, Refusal, Whole } from '../src/types.ts';
import { escapeHTML, formInput, htmlPage, htmlPresenter, type HTMLPresenter, type Submission } from '../node/html-presenter.ts';

type Saved = { schema: Json; input: JsonGroup };
type Forms = Map<string, Saved>;

const maxForms = 32;
const maxFormBytes = 8 * 1024;
const encoder = new TextEncoder();

const delay = (ms: number): Promise<void> => new Promise(resolve => { window.setTimeout(resolve, ms); });

const statusOf = (r: Refusal): number => {
  switch (r.code) {
    case 'gone': return 404;
    case 'forbidden': return 403;
    case 'off': return 409;
    case 'stale': return 412;
    default: return 422;
  }
};

function recalled(forms: Forms, address: string, path: Path, schema: Json | undefined): JsonGroup | undefined {
  const entry = forms.get(JSON.stringify([address, path]));
  return entry && schema !== undefined && same(entry.schema, schema) ? entry.input : undefined;
}

function remember(forms: Forms, address: string, path: Path, schema: Json | undefined, input: JsonGroup): void {
  if (schema === undefined) return;
  const key = JSON.stringify([address, path]);
  forms.delete(key);
  const reusable = argumentsOf(schema).filter(arg => arg.schema.writeOnly !== true && arg.schema.format !== 'password');
  if (!reusable.length) return;
  const values = Object.fromEntries(reusable.filter(arg => Object.hasOwn(input, arg.name)).map(arg => [arg.name, input[arg.name]!]));
  if (encoder.encode(key).byteLength + encoder.encode(JSON.stringify([schema, values])).byteLength > maxFormBytes) return;
  if (forms.size >= maxForms) forms.delete(forms.keys().next().value!);
  forms.set(key, { schema, input: values });
}

export function browserHtmlHandler<Context>(
  protocol: Protocol<Context>,
  mount = '',
  presenter: HTMLPresenter = htmlPresenter,
): HTTPHandler<Context> {
  const base = pathOf(mount);
  const routes = routesOf(protocol.scenes);
  const forms: Forms = new Map();

  const href = (address: string): string | undefined => {
    const split = splitAddress(address);
    const steps = split && addressSteps(split.path);
    if (!steps || steps.some(step => !step || step === '.' || step === '..' || /[\\/\x00-\x1f\x7f]/.test(step))) {
      return undefined;
    }
    const query = new URLSearchParams(split.query.map(([name, value]) => [name, value])).toString();
    return ((base + (steps.length ? '/' + steps.map(encodeURIComponent).join('/') : '')) || '/') + (query ? '?' + query : '');
  };

  const document = (status: number, title: string, body: string): HTTPResponse => [status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  }, '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + escapeHTML(title) +
    '</title></head><body><main data-kind="scene">' + body + '</main></body></html>'];

  const problem = (status: number, text: string): HTTPResponse =>
    document(status, 'Libretto', '<p data-kind="refusal">' + escapeHTML(text) + '</p>');

  const redirect = (address: string, conversation?: Path): HTTPResponse => {
    const location = href(address);
    const asked = conversation ? (location?.includes('?') ? '&' : '?') + 'conversation=' + encodeURIComponent(JSON.stringify(conversation)) : '';
    return location ? [303, { location: location + asked, 'cache-control': 'no-store' }, ''] : problem(502, 'The app returned an invalid scene address.');
  };

  return async (context, req) => {
    const full = req.path.split('?')[0]!;
    if (base && full !== base && !full.startsWith(base + '/')) return undefined;
    const local = full.slice(base.length) || '/';
    const steps = addressSteps(local);
    const found = steps && routes.match(steps, true);
    if (!steps || steps.some(step => !step || step === '.' || step === '..' || /[\\/\x00-\x1f\x7f]/.test(step))) return undefined;

    const asked = new URLSearchParams(req.path.slice(full.length));
    asked.delete('conversation');
    const address = '/' + steps.map(encodeURIComponent).join('/') + (asked.size > 0 ? '?' + asked.toString() : '');
    if (req.method !== 'GET' && req.method !== 'POST') return [405, { allow: 'GET, POST' }, ''];
    if (req.method === 'POST') {
      if (String(req.headers?.['content-type']).split(';')[0]!.trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
        return problem(415, 'Submit URL-encoded form fields.');
      }
    }

    const scene = await protocol.read(context, { address });
    if ('moved' in scene) return redirect(scene.moved);
    if ('sentence' in scene) return problem(statusOf(scene), scene.sentence);
    if (!('tree' in scene)) throw new Error('A full read must give the scene tree.');

    const show = (whole: Whole, sent?: Submission): HTTPResponse => {
      const page = htmlPage(address, whole, href, sent, (path, schema) => recalled(forms, address, path, schema), presenter);
      const name = found?.scene.name;
      return document(sent ? statusOf(sent.refusal) : 200, name ?? 'Libretto',
        (sent ? '<p data-kind="refusal">' + escapeHTML(sent.refusal.sentence) + '</p>' : '') + page.render());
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
          return [status, { ...headers, refresh: '1' }, body];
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
        return redirect(answer.moved ?? address, answer.moved ? undefined : parent);
      }
      remember(forms, address, path, action.input, input);
      return redirect(answer.moved ?? address);
    }
    const current = await protocol.read(context, { address });
    if ('moved' in current) return redirect(current.moved);
    if ('sentence' in current) return problem(statusOf(current), current.sentence);
    return show('tree' in current ? current : scene, { path, fields, refusal: answer });
  };
}
