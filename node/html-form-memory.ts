import { createHash, randomUUID } from 'node:crypto';
import { argumentsOf } from '../src/presenter.ts';
import { same } from '../src/json.ts';
import type { HTTPRequest } from '../src/resources.ts';
import type { Json, JsonGroup, Path } from '../src/types.ts';

type Saved = { schema: Json; input: JsonGroup };
type Forms = Map<string, Saved>;
const maxBrowsers = 256;
const maxForms = 32;
const maxFormBytes = 8 * 1024;

/** One HTML mount's recent forms. The session cookie carries only a random identifier. */
export class HTMLFormMemory {
  private readonly sessions = new Map<string, Forms>();

  browser(request: HTTPRequest, base: string): { forms: Forms; cookie?: string } {
    // Cookies share a host across ports. Give each origin and mount its own name.
    const scope = JSON.stringify([request.headers?.host ?? '', base]);
    const name = 'libretto-forms-' + createHash('sha256').update(scope).digest('hex').slice(0, 16);
    const header = request.headers?.cookie;
    const token = typeof header === 'string' ? header.split(';').map(s => s.trim())
      .find(s => s.startsWith(name + '='))?.slice(name.length + 1) : undefined;
    if (token !== undefined) {
      const forms = this.sessions.get(token);
      if (forms) {
        this.sessions.delete(token);
        this.sessions.set(token, forms);
        return { forms };
      }
    }

    const id = randomUUID();
    const forms: Forms = new Map();
    if (this.sessions.size >= maxBrowsers) this.sessions.delete(this.sessions.keys().next().value!);
    this.sessions.set(id, forms);
    const path = base && !/[;\s\x00-\x1f\x7f]/.test(base) ? base : '/';
    return { forms, cookie: name + '=' + id + '; Path=' + path + '; HttpOnly; SameSite=Lax' };
  }
}

export function recalled(forms: Forms, address: string, path: Path, schema: Json | undefined): JsonGroup | undefined {
  const entry = forms.get(JSON.stringify([address, path]));
  return entry && schema !== undefined && same(entry.schema, schema) ? entry.input : undefined;
}

export function remember(forms: Forms, address: string, path: Path, schema: Json | undefined, input: JsonGroup): void {
  if (schema === undefined) return;
  const key = JSON.stringify([address, path]);
  forms.delete(key);
  const reusable = argumentsOf(schema).filter(arg => arg.schema.writeOnly !== true && arg.schema.format !== 'password');
  if (!reusable.length) return;
  const values = Object.fromEntries(reusable.filter(arg => Object.hasOwn(input, arg.name)).map(arg => [arg.name, input[arg.name]!]));
  if (Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify([schema, values])) > maxFormBytes) return;
  if (forms.size >= maxForms) forms.delete(forms.keys().next().value!);
  forms.set(key, { schema, input: values });
}
