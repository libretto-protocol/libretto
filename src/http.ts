/**
 * The binding for HTTP (bindings/http.md), for readers that know Libretto: a scene's address is the resource, a read
 * is a `GET` of it, and an act or a check is a `POST` to it. A refusal is a problem document (RFC 9457).
 *
 * It is built on the three functions of a server and on nothing else, and it knows no transport: `handle` takes one
 * request as plain values and answers one response as plain values. A transport (node/http.ts) reads the request off
 * the wire, says which seat sent it, and writes the response. The stream of a scene's changes is the transport's,
 * since it needs a timer.
 *
 * `httpSeated` is the reader's half: the three functions asked over HTTP.
 *
 * A plain web API for programs that know nothing of Libretto, made from an app's declared routes, is not here.
 */
import type { ActAnswer, CheckAnswer, Json, JsonGroup, Path, ReadAnswer, Seated, Server } from './types.ts';

/** A request as plain values. A header's name is in lower case. `target` is the path and query that were asked for. */
export type HttpRequest = {
  readonly method: string;
  readonly target: string;
  readonly headers: { readonly [name: string]: string | undefined };
  readonly body?: string;
};

/** A response as plain values. */
export type HttpResponse = {
  readonly status: number;
  readonly headers: { readonly [name: string]: string };
  readonly body: string;
};

export type HttpOptions = {
  /** The longest a read is held, in seconds. 30 where it is not given. */
  readonly longest?: number;
};

export interface HttpBinding<Seat> {
  /** One request as one seat. */
  handle(seat: Seat, request: HttpRequest): Promise<HttpResponse>;
  /** What a read asks for, from its request's target and headers, for a transport that streams; or why they are not a read's, as a sentence. */
  readOf(request: HttpRequest): ReadOf | string;
}

/** What a `GET` asks for, as the members of a read (spec 6.1) other than the version it starts from. */
export type ReadOf = {
  readonly address: string;
  readonly since?: string;
  readonly wait?: number;
  readonly settled?: boolean;
  readonly part?: Path;
  readonly last?: number;
};

const JSON_TYPE = 'application/json';
const PROBLEM = 'application/problem+json';

/** The status each code of a refusal is answered with. A code the binding does not know is a 422. */
const STATUS: { readonly [code: string]: number } = {
  off: 409,
  invalid: 422,
  gone: 404,
  stale: 412,
  forbidden: 403,
};

const isObject = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPath = (value: unknown): value is string[] => Array.isArray(value) && value.every(step => typeof step === 'string');

/** A version as an entity tag. */
export const tagOf = (version: string): string => JSON.stringify(version);
/**
 * A version as the entity tag of the plain form (bindings/http.md section 8.2). The two forms at one address are two
 * representations of one resource, and HTTP gives two representations that differ two strong tags (RFC 9110, 8.8.3).
 */
export const plainTagOf = (version: string): string => JSON.stringify(`plain:${version}`);
/** An entity tag of Libretto's own form back as a version. A weak tag is read as a strong one. */
export function versionOfTag(tag: string | undefined): string | undefined {
  if (tag === undefined) return undefined;
  const bare = tag.trim().replace(/^W\//, '');
  if (bare.length < 2 || bare[0] !== '"' || bare[bare.length - 1] !== '"') return undefined;
  try {
    const read = JSON.parse(bare) as unknown;
    return typeof read === 'string' && read !== '' ? read : undefined;
  } catch {
    return undefined;
  }
}

/** The entity tags of a header that lists them, such as `If-Match` and `If-None-Match`, each as it is written. */
const tagsOf = (header: string): string[] => header.match(/(?:W\/)?"(?:[^"\\]|\\.)*"/g) ?? [];

/**
 * Whether an `If-Match` header holds for a scene whose version now is `version` (RFC 9110, 13.1.1): `*` holds for any
 * scene that is there, and a list of entity tags holds where one of them is the version's, in either form, compared
 * strongly, so a weak tag never holds.
 */
export function ifMatchHolds(header: string, version: string | undefined): boolean {
  if (version === undefined) return false;
  if (header.trim() === '*') return true;
  const now = [tagOf(version), plainTagOf(version)];
  return tagsOf(header).some(tag => now.indexOf(tag) >= 0);
}

/**
 * Whether an `If-None-Match` header names the representation whose tag is `tag` (RFC 9110, 13.1.2), so that a read is
 * answered `304`: `*`, or one of the tags it lists, compared weakly.
 */
export function noneMatchFails(header: string | undefined, tag: string): boolean {
  if (header === undefined) return false;
  if (header.trim() === '*') return true;
  return tagsOf(header).some(each => each.replace(/^W\//, '') === tag);
}

/**
 * An `Idempotency-Key` as it travels: a Structured Field String (RFC 9651), in double quotes, as the header's draft
 * asks. A key written bare is taken as it is.
 */
export const keyHeader = (key: string): string => `"${key.replace(/[\\"]/g, mark => `\\${mark}`)}"`;
export function keyOf(header: string | undefined): string | undefined {
  const given = header?.trim();
  if (given === undefined || given === '') return undefined;
  if (given.length >= 2 && given.startsWith('"') && given.endsWith('"')) {
    const key = given.slice(1, -1).replace(/\\(.)/g, '$1');
    return key === '' ? undefined : key;
  }
  return given;
}

/**
 * What an act's `If-Match` comes to: undefined where none was given, the refusal where it does not hold, and otherwise
 * the version it held at. HTTP says the method is then not performed, whatever the app would have judged: the scene is
 * read as the seat, and its version compared. The act that follows is another request to the server, so a change
 * between the two is not caught here; the version goes with the act as `at` as well, where the server's own judgment
 * still applies.
 */
export async function unmatched<Seat>(server: Server<Seat>, seat: Seat, address: string, header: string | undefined): Promise<{ readonly refused: JsonGroup } | { readonly version: string } | undefined> {
  if (header === undefined) return undefined;
  const now = await server.read(seat, { address }) as ReadAnswer & JsonGroup;
  const version = typeof now.version === 'string' ? now.version : undefined;
  if (version !== undefined && ifMatchHolds(header, version)) return { version };
  return { refused: { taken: false, sentence: 'The scene is not at the version this request names.', code: 'stale' } };
}

/**
 * What a read's answer tells a cache. A scene is what one seat is shown, so no shared cache may keep it; a cache that
 * keeps it for its seat asks again before using it; a difference or a held read is never kept, since its body is not
 * the representation its tag names (bindings/http.md section 2).
 */
const VARY = 'Accept, Libretto-Since, Libretto-Part, Libretto-Last, Prefer';
export const KEPT_FOR_THE_SEAT = 'private, no-cache';
export const NOT_KEPT = 'no-store';

/** The preferences of a `Prefer` header (RFC 7240): each token, and its value where it has one. */
function preferences(header: string | undefined): Map<string, string> {
  const found = new Map<string, string>();
  for (const part of (header ?? '').split(',')) {
    const [name, value] = part.split(';')[0]?.split('=') ?? [];
    if (name !== undefined && name.trim() !== '') found.set(name.trim().toLowerCase(), (value ?? '').trim().replace(/^"|"$/g, ''));
  }
  return found;
}

/** A response with JSON in it. */
const json = (status: number, body: Json, headers: { readonly [name: string]: string } = {}): HttpResponse => ({
  status,
  headers: { 'content-type': status >= 400 ? PROBLEM : JSON_TYPE, ...headers },
  body: JSON.stringify(body),
});

/** A refusal as a problem document: the answer the protocol gives, with the problem document's own members beside it. */
export function problem(answer: JsonGroup): HttpResponse {
  const code = typeof answer.code === 'string' ? answer.code : undefined;
  const status = code === undefined ? 422 : STATUS[code] ?? 422;
  return json(status, { ...answer, status, detail: answer.sentence as Json });
}

/** The binding for a server. */
export function http<Seat>(server: Server<Seat>, options: HttpOptions = {}): HttpBinding<Seat> {
  const longest = options.longest ?? 30;

  const readOf = (request: HttpRequest): ReadOf | string => {
    const address = request.target;
    if (address[0] !== '/') return 'A request names a scene by its address, which starts with "/".';
    const prefer = preferences(request.headers.prefer);
    const since = request.headers['libretto-since'];
    const wait = prefer.has('wait') ? Number(prefer.get('wait')) : undefined;
    if (wait !== undefined && !(wait >= 0)) return 'The preference "wait" is a number of seconds.';
    let part: unknown;
    if (request.headers['libretto-part'] !== undefined) {
      try {
        part = JSON.parse(request.headers['libretto-part']);
      } catch {
        return 'The header Libretto-Part is a path written as JSON, such as ["desk", "lines"].';
      }
      if (!isPath(part)) return 'The header Libretto-Part is a path written as JSON, such as ["desk", "lines"].';
    }
    const lastText = request.headers['libretto-last'];
    const last = lastText === undefined ? undefined : Number(lastText);
    if (last !== undefined && !(Number.isInteger(last) && last > 0)) return 'The header Libretto-Last is a whole number above zero.';
    return {
      address,
      ...(since === undefined || since === '' ? {} : { since }),
      ...(wait === undefined ? {} : { wait: Math.min(wait, longest) }),
      ...(prefer.has('settled') ? { settled: true } : {}),
      ...(part === undefined ? {} : { part: part as Path }),
      ...(last === undefined ? {} : { last }),
    };
  };

  const read = async (seat: Seat, request: HttpRequest): Promise<HttpResponse> => {
    const of = readOf(request);
    if (typeof of === 'string') return problem({ sentence: of, code: 'invalid' });
    const settled = of.settled === true && of.wait === undefined ? { wait: longest } : {};
    const answer = await server.read(seat, { ...of, ...settled }) as ReadAnswer & JsonGroup;
    // The preferences that were honoured (RFC 7240): `wait` as the time it was held for at most, and `settled`.
    const held = of.wait !== undefined || of.settled === true;
    const applied = [of.settled === true ? 'settled' : undefined, of.wait === undefined ? undefined : `wait=${of.wait}`].filter(each => each !== undefined).join(', ');
    const said = { vary: VARY, ...(applied === '' ? {} : { 'preference-applied': applied }) };
    if (typeof answer.version === 'string') {
      const tag = tagOf(answer.version);
      const whole = answer.tree !== undefined;
      const caching = { ...said, etag: tag, 'cache-control': whole && !held ? KEPT_FOR_THE_SEAT : NOT_KEPT };
      // A program that knows only HTTP asks whether what it holds is still the scene, and is told so in no more words.
      if (whole && of.since === undefined && noneMatchFails(request.headers['if-none-match'], tag)) return { status: 304, headers: caching, body: '' };
      return json(200, answer, caching);
    }
    if (typeof answer.moved === 'string') return json(200, answer, { ...said, 'cache-control': NOT_KEPT });
    return problem(answer);
  };

  const post = async (seat: Seat, request: HttpRequest): Promise<HttpResponse> => {
    let body: unknown;
    try {
      body = request.body === undefined || request.body === '' ? {} : JSON.parse(request.body);
    } catch {
      return problem({ taken: false, sentence: 'The body is not JSON.', code: 'invalid' });
    }
    const checking = (request.headers['libretto-request'] ?? 'act').trim().toLowerCase() === 'check';
    const refuse = (sentence: string): HttpResponse => problem(checking ? { ok: false, sentence, code: 'invalid' } : { taken: false, sentence, code: 'invalid' });
    if (!isObject(body)) return refuse('The body is a JSON object with the action\'s "path", and its "input" where it takes arguments.');
    if (!isPath(body.path) || body.path.length === 0) return refuse('Give "path": the action\'s name, a list of strings such as ["items", "b7", "remove"].');
    if (body.input !== undefined && !isObject(body.input)) return refuse('"input" is an object, each argument under its name.');
    const of = readOf(request);
    if (typeof of === 'string') return refuse(of);
    const address = of.address;

    if (checking) {
      const answer = await server.check(seat, { address, path: body.path, ...(body.input === undefined ? {} : { input: body.input }) }) as CheckAnswer & JsonGroup;
      return answer.ok === true ? json(200, answer) : problem(answer);
    }
    // `at`, the version the seat chose on, has a header of its own: what it refuses is the server's judgment (spec 6.2).
    // `If-Match` keeps HTTP's meaning, and is refused here wherever the scene is not at that version.
    const matched = await unmatched(server, seat, address, request.headers['if-match']);
    if (matched !== undefined && 'refused' in matched) return problem(matched.refused);
    const given = request.headers['libretto-at']?.trim();
    const at = given !== undefined && given !== '' ? given : matched?.version;
    const key = keyOf(request.headers['idempotency-key']);
    const answer = await server.act(seat, {
      address,
      path: body.path,
      ...(body.input === undefined ? {} : { input: body.input }),
      ...(at === undefined ? {} : { at }),
      ...(key === undefined ? {} : { key }),
      ...(at === undefined || of.part === undefined ? {} : { part: of.part }),
      ...(at === undefined || of.last === undefined ? {} : { last: of.last }),
    }) as ActAnswer & JsonGroup;
    if (answer.taken !== true) return problem(answer);
    return json(200, answer, typeof answer.version === 'string' ? { etag: tagOf(answer.version) } : {});
  };

  const handle = async (seat: Seat, request: HttpRequest): Promise<HttpResponse> => {
    const method = request.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD') {
      const response = await read(seat, request);
      return method === 'HEAD' ? { ...response, body: '' } : response;
    }
    if (method === 'POST') return post(seat, request);
    return { ...json(405, { sentence: 'A scene is read with GET, and acted on or checked with POST.', status: 405 }), headers: { 'content-type': PROBLEM, allow: 'GET, HEAD, POST' } };
  };

  return { handle, readOf };
}

/**
 * The three functions of a server, asked over HTTP as a reader that knows Libretto: the other half of the binding.
 * `send` carries one request and gives back its response, by whatever means the place it runs has. `headers` go with
 * every request, such as the seat's credentials.
 */
export function httpSeated(send: (request: HttpRequest) => Promise<HttpResponse>, given: { readonly [name: string]: string } = {}): Seated {
  // A reader asks for Libretto's own form, which an app with a map serves beside its plain one.
  const headers = { accept: 'application/vnd.libretto+json', ...given };
  const answer = async (request: HttpRequest): Promise<JsonGroup> => {
    const response = await send(request);
    let body: unknown;
    try {
      body = JSON.parse(response.body);
    } catch {
      return { sentence: `The server answered ${response.status} with no answer of the protocol.`, code: 'broken' };
    }
    if (!isObject(body)) return { sentence: `The server answered ${response.status} with no answer of the protocol.`, code: 'broken' };
    // A problem document's own members are the transport's, not the protocol's.
    if (response.status >= 400) {
      const { status: _status, detail: _detail, type: _type, title: _title, ...refusal } = body;
      return typeof refusal.sentence === 'string' ? refusal : { sentence: typeof body.detail === 'string' ? body.detail : `The server answered ${response.status}.`, code: 'broken' };
    }
    return body;
  };
  const view = (part: Path | undefined, last: number | undefined): { [name: string]: string } => ({
    ...(part === undefined ? {} : { 'libretto-part': JSON.stringify(part) }),
    ...(last === undefined ? {} : { 'libretto-last': String(last) }),
  });
  return {
    read: async request => {
      const prefer = [request.settled === true ? 'settled' : undefined, request.wait === undefined ? undefined : `wait=${request.wait}`].filter(each => each !== undefined).join(', ');
      return await answer({
        method: 'GET',
        target: request.address,
        headers: { ...headers, ...(request.since === undefined ? {} : { 'libretto-since': request.since }), ...(prefer === '' ? {} : { prefer }), ...view(request.part, request.last) },
      }) as ReadAnswer;
    },
    act: async request => {
      const given = await answer({
        method: 'POST',
        target: request.address,
        headers: {
          ...headers,
          'content-type': 'application/json',
          ...(request.at === undefined ? {} : { 'libretto-at': request.at, ...view(request.part, request.last) }),
          ...(request.key === undefined ? {} : { 'idempotency-key': keyHeader(request.key) }),
        },
        body: JSON.stringify({ path: request.path, ...(request.input === undefined ? {} : { input: request.input }) }),
      });
      return (given.taken === true ? given : { taken: false, ...given }) as ActAnswer;
    },
    check: async request => {
      const given = await answer({
        method: 'POST',
        target: request.address,
        headers: { ...headers, 'content-type': 'application/json', 'libretto-request': 'check' },
        body: JSON.stringify({ path: request.path, ...(request.input === undefined ? {} : { input: request.input }) }),
      });
      return (given.ok === true ? given : { ok: false, ...given }) as CheckAnswer;
    },
  };
}
