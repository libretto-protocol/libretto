/**
 * The binding for the Model Context Protocol (bindings/mcp.md): the three requests as four fixed tools, `read`,
 * `act`, `destroy` and `check`, so that a model in any host reads a scene and acts in it.
 *
 * It is built on the three functions of a server and on nothing else. It holds no app's state, makes no versions and
 * remembers nothing of a caller between two calls: the address and the version are arguments of every call.
 *
 * It knows no transport. `handle` takes one message of that protocol as a JSON value and answers the message to send
 * back, or nothing where the message asks for no answer. Reading lines from a process's input, or a body from an HTTP
 * request, is the caller's, and so is saying which seat a message comes from.
 *
 * A call may ask the person a question while it runs (bindings/mcp.md section 7a): the app is given `ask` through its
 * seat, by the option `asking`, wherever the client can be asked.
 */
import { MARK, memberOf } from './apply.ts';
import { actionAt, at } from './path.ts';
import { fillTemplate, stepsOfKey, type AppMap, type MappedAction } from './map.ts';
import { mark, nameOf } from './tools.ts';
import type { ActAnswer, CheckAnswer, Json, JsonGroup, Path, ReadAnswer, Server } from './types.ts';

export type McpOptions<Seat = unknown> = {
  /** The server's name and version, as that protocol's `serverInfo` says them. */
  readonly name: string;
  readonly version: string;
  /** The server's name as a person reads it. */
  readonly title?: string;
  /** What a model is told of the app before it reads anything, ahead of the binding's own few sentences. */
  readonly instructions?: string;
  /** The address a model reads first. `/` where it is not given. */
  readonly first?: string;
  /** The longest a read is held, in seconds. 20 where it is not given. */
  readonly longest?: number;
  /** How many of a long list's last rows a read gives where the model says no `last`. 30 where it is not given. */
  readonly last?: number;
  /** The most characters one answer holds. 40,000 where it is not given. */
  readonly most?: number;
  /** `true`: the app reaches outside itself, which the tools' hints then say. */
  readonly openWorld?: boolean;
  /**
   * The app's map (map.ts). With it, every action of every scene is also a tool of its own, its scene's template's
   * values and its rows' `id`s among its arguments (bindings/mcp.md section 6). The list is the same for every caller.
   */
  readonly map?: AppMap;
  /**
   * The seat a call is made as where the client can ask the person something (section 7a): the seat given to
   * `handle`, with `ask` added in the app's own way. It is not called where the client cannot be asked, so a seat
   * that was not given `ask` is how the app learns that it cannot ask.
   */
  readonly asking?: (seat: Seat, ask: Ask) => Seat;
  /**
   * The face as a page a host draws in the conversation (bindings/mcp.md section 7c): one self-contained HTML document,
   * as `faceApp` of `@viliai/libretto/face-app` builds it. With it, the tool `show` draws a scene for the person, who
   * reads it and uses its actions there, through the same tools the model uses.
   */
  readonly face?: string;
};

/** Where the face is, as a page a host draws in the conversation, and its media type (MCP Apps, 2026-01-26). */
export const FACE_URI = 'ui://libretto/face';
export const FACE_TYPE = 'text/html;profile=mcp-app';

/** A question for the person, asked while a call runs: a form, as the protocol's elicitation has one. */
export type Question = {
  /**
   * The question's name within the call, the same each time the call is run. Where it is not given, the questions
   * are named by the order they are asked in. With the protocol's revision 2026-07-28 a call that asks is run again
   * once it is answered, so an action asks before it changes anything.
   */
  readonly key?: string;
  /** What is asked, in words the person reads. */
  readonly message: string;
  /** What the answer holds: a flat object schema of strings, numbers, booleans and choices. Never a secret. */
  readonly requestedSchema: JsonGroup;
};
/** The person's answer: given (with what they gave), turned down, or set aside without an answer. */
export type Reply = { readonly action: 'accept' | 'decline' | 'cancel'; readonly content?: JsonGroup };
export type Ask = (question: Question) => Promise<Reply>;

/**
 * What a transport that keeps a connection gives the binding, for a client of a revision before 2026-07-28: a way to
 * send a request of the server's own and wait for its answer, and the capabilities the client declared when it began.
 */
export type Peer = {
  readonly request: (method: string, params: JsonGroup) => Promise<Json>;
  readonly capabilities: JsonGroup | undefined;
};

const INPUT_REQUIRED = Symbol.for('libretto.mcp.inputRequired');
/**
 * Thrown by `ask` under revision 2026-07-28 where the question is not answered yet: the call is answered
 * `input_required`, and runs again once the client has the answer. An engine that catches what an action throws lets
 * this through (`isInputRequired`).
 */
export class InputRequired extends Error {
  readonly [INPUT_REQUIRED] = true;
  readonly key: string;
  readonly question: Question;
  constructor(key: string, question: Question) {
    super('The call waits for the person\'s answer.');
    this.key = key;
    this.question = question;
  }
}
export const isInputRequired = (error: unknown): error is InputRequired => typeof error === 'object' && error !== null && (error as { [INPUT_REQUIRED]?: boolean })[INPUT_REQUIRED] === true;

/** A tool as that protocol lists it. */
export type McpTool = {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: JsonGroup;
  readonly annotations: JsonGroup;
  /** What a host reads beside the tool: the page it draws for a call, for `show`. */
  readonly _meta?: JsonGroup;
};

/** What a tool answers: the request's answer as a value and as the same JSON in text, and whether it is a refusal. */
export type McpResult = {
  readonly content: ReadonlyArray<{ readonly type: 'text'; readonly text: string }>;
  readonly structuredContent: Json;
  readonly isError?: true;
};

export interface McpBinding<Seat> {
  /** The four tools, the same at every listing. */
  readonly tools: readonly McpTool[];
  /** One call of a tool as one seat. Undefined where the binding has no tool of that name. */
  call(seat: Seat, name: string, args: unknown): Promise<McpResult | undefined>;
  /**
   * One message of the protocol, as a JSON value. It answers the message to send back, or undefined for none. `peer`
   * is the transport's connection, where it keeps one: a call by a client of an earlier revision asks through it.
   */
  handle(seat: Seat, message: Json, peer?: Peer): Promise<Json | undefined>;
}

/** The revisions of the protocol this binding answers, the newest first. */
export const REVISIONS: readonly string[] = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'];
/** The revisions that have no handshake and no session. */
const STATELESS: readonly string[] = ['2026-07-28'];

const isObject = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPath = (value: unknown): value is string[] => Array.isArray(value) && value.every(step => typeof step === 'string');

const refusalOf = (sentence: string, code: string): { readonly sentence: string; readonly code: string } => ({ sentence, code });

const ADDRESS = { type: 'string', description: 'The address of the scene, such as "/orders/42".' };
const PATH = { type: 'array', items: { type: 'string' }, description: 'The action\'s name: the keys on the way down to it in the tree, a row named by its "id". For example ["items", "b7", "remove"].' };
const INPUT = { type: 'object', description: 'The action\'s arguments, as its "input" schema in the tree describes them. Leave it out for an action with no "input".' };

/** The binding for a server. */
export function mcp<Seat>(server: Server<Seat>, options: McpOptions<Seat>): McpBinding<Seat> {
  const first = options.first ?? '/';
  const longest = options.longest ?? 20;
  const lastOf = options.last ?? 30;
  const most = options.most ?? 40000;
  const open = options.openWorld === true;

  const instructions = [
    options.instructions,
    `This app is read and used as scenes. Call "read" with an address, first ${JSON.stringify(first)}, to get the scene there as one JSON tree: what is so, and what can be done.`,
    'In a tree, an object with "$": "action" is something you can do. Its name is its path, and you do it with "act" (or "destroy" where its "effect" is "destroy"). An action with "off" cannot be done now, and "off" says why. An object with "$": "link" leads to another scene: read its "to".',
    'Every answer names a "version". Give it back as "since" on the next read of that address, or as "at" on an act, to get only what changed.',
  ].filter(line => line !== undefined).join('\n\n');

  const tools: McpTool[] = [
    {
      name: 'read',
      title: 'Read a scene',
      description: [
        'Reads the scene at an address: one JSON tree of what is so and what can be done there.',
        'The answer is {"version", "tree"}, or {"version", "since", "changes"} where you gave "since", or {"moved"} with the address to read in its place, or a refusal with a "sentence".',
        `"busy": true says more is coming without anyone acting, such as a reply being written. To wait for it, read again with "settled": true. To wait for anything to change, read with "since" and "wait". A read is held for at most ${longest} seconds; where nothing changed by then, read again.`,
        `A long list is given by its last ${lastOf} rows, and "cut" says how many it has. Give "last" for more, or "part" to read one part of a large scene.`,
      ].join(' '),
      inputSchema: {
        type: 'object',
        properties: {
          address: ADDRESS,
          since: { type: 'string', description: 'The version you last read at this address. The answer then holds only what changed.' },
          wait: { type: 'number', description: 'With "since": seconds to wait for a change before answering that nothing changed.' },
          settled: { type: 'boolean', description: 'true: answer once nothing more is coming.' },
          part: { type: 'array', items: { type: 'string' }, description: 'A path to one part of the scene, such as ["desk"]. The answer holds that part only.' },
          last: { type: 'integer', minimum: 1, description: 'How many of a long list\'s last rows to give.' },
        },
        required: ['address'],
      },
      annotations: { readOnlyHint: true, openWorldHint: open },
    },
    {
      name: 'act',
      title: 'Do an action',
      description: 'Does an action of a scene, named by its path in the tree. The answer {"taken": true} says the action was recorded; what it causes shows in the scene, then or later, so read again (with "settled": true to wait for the outcome). With "at", the answer carries the "changes" it made. A refusal has "taken": false and a "sentence" that says why, and "issues" by argument where the arguments did not fit. An action whose "effect" is "destroy" is done with the tool "destroy".',
      inputSchema: {
        type: 'object',
        properties: { address: ADDRESS, path: PATH, input: INPUT, at: { type: 'string', description: 'The version you had read when you chose the action.' } },
        required: ['address', 'path'],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: open },
    },
    {
      name: 'destroy',
      title: 'Do an action that cannot be undone',
      description: 'Does an action whose "effect" in the tree is "destroy": what it does cannot be undone. It takes the same arguments as "act" and answers the same.',
      inputSchema: {
        type: 'object',
        properties: { address: ADDRESS, path: PATH, input: INPUT, at: { type: 'string', description: 'The version you had read when you chose the action.' } },
        required: ['address', 'path'],
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: open },
    },
    {
      name: 'check',
      title: 'Check an action',
      description: 'Asks what "act" would answer for an action with these arguments, and does nothing. The answer is {"ok": true}, or the refusal with "ok": false.',
      inputSchema: {
        type: 'object',
        properties: { address: ADDRESS, path: PATH, input: INPUT },
        required: ['address', 'path'],
      },
      annotations: { readOnlyHint: true, openWorldHint: open },
    },
  ];
  if (options.face !== undefined) {
    tools.push({
      name: 'show',
      title: 'Show a scene to the person',
      description: 'Shows the scene at an address to the person, drawn in the conversation, where they can read it and use its actions themselves. Use it where the person would rather see the scene than be told of it, or should do something there themselves. It answers what "read" answers, so you see what they see.',
      inputSchema: { type: 'object', properties: { address: ADDRESS }, required: ['address'] },
      annotations: { readOnlyHint: true, openWorldHint: open },
      _meta: { ui: { resourceUri: FACE_URI } },
    });
  }

  const result = (answer: Json, refused: boolean): McpResult => ({
    content: [{ type: 'text', text: JSON.stringify(answer) }],
    structuredContent: answer,
    ...(refused ? { isError: true as const } : {}),
  });
  const refuse = (answer: JsonGroup): McpResult => result(answer, true);

  /** Why a call's own arguments are not what its tool takes, or undefined. */
  const misfit = (name: string, args: JsonGroup): string | undefined => {
    if (typeof args.address !== 'string' || args.address[0] !== '/') return 'Give "address": the address of a scene, a string that starts with "/".';
    if (name === 'read') {
      if (args.since !== undefined && typeof args.since !== 'string') return '"since" is a version, a string.';
      if (args.wait !== undefined && (typeof args.wait !== 'number' || !(args.wait >= 0))) return '"wait" is a number of seconds.';
      if (args.settled !== undefined && typeof args.settled !== 'boolean') return '"settled" is true or false.';
      return undefined;
    }
    if (!isPath(args.path) || args.path.length === 0) return 'Give "path": the action\'s name, a list of strings such as ["items", "b7", "remove"].';
    if (args.input !== undefined && !isObject(args.input)) return '"input" is an object, each argument under its name.';
    if (name !== 'check' && args.at !== undefined && typeof args.at !== 'string') return '"at" is a version, a string.';
    return undefined;
  };

  /** The sizes of what a node holds, for a model that has to choose a part to read. */
  const sizes = (node: Json, part: Path): string => {
    if (!isObject(node) || memberOf(node, MARK) === 'action') return '';
    const said: string[] = [];
    for (const name of Object.keys(node)) {
      if (name === MARK) continue;
      const key = name.charCodeAt(0) === 36 ? name.slice(1) : name;
      said.push(`${JSON.stringify([...part, key])} (${JSON.stringify(node[name]).length} characters)`);
      if (said.length === 20) break;
    }
    return said.join(', ');
  };

  const read = async (seat: Seat, args: JsonGroup): Promise<McpResult> => {
    const settled = args.settled === true;
    const asked = typeof args.wait === 'number' ? Math.min(args.wait, longest) : settled ? longest : undefined;
    const part = args.part as Path | undefined;
    const answer = await server.read(seat, {
      address: args.address as string,
      ...(args.since === undefined ? {} : { since: args.since as string }),
      ...(asked === undefined ? {} : { wait: asked }),
      ...(settled ? { settled: true } : {}),
      ...(part === undefined ? {} : { part }),
      last: args.last === undefined ? lastOf : args.last as number,
    }) as ReadAnswer & JsonGroup;
    const refused = typeof answer.sentence === 'string' && answer.tree === undefined && answer.changes === undefined && answer.moved === undefined;
    const size = JSON.stringify(answer).length;
    if (refused || size <= most) return result(answer, refused);
    // The answer is more than a host takes. The model is told what the scene holds, so that it reads less.
    if (isObject(answer.tree)) {
      const node = at(answer.tree, part ?? []);
      const held = node === undefined ? '' : sizes(node, part ?? []);
      return refuse(refusalOf(`The scene is ${size} characters as asked for, and one answer holds at most ${most}. Read less of it: give a smaller "last", or read one part by giving "part".${held === '' ? '' : ` It holds ${held}.`}`, 'large'));
    }
    return refuse(refusalOf(`What changed since that version is ${size} characters, and one answer holds at most ${most}. Read the scene again without "since".`, 'large'));
  };

  /** The `effect` of the action a path names, as the seat sees the scene now, or undefined where no action is found. */
  const effectOf = async (seat: Seat, address: string, path: Path): Promise<{ readonly effect: Json | undefined } | undefined> => {
    const answer = await server.read(seat, { address, part: path }) as ReadAnswer & JsonGroup;
    if (!isObject(answer.tree)) return undefined;
    const action = actionAt(answer.tree, path);
    return action === undefined ? undefined : { effect: memberOf(action, 'effect') };
  };

  const act = async (seat: Seat, name: 'act' | 'destroy', args: JsonGroup): Promise<McpResult> => {
    const address = args.address as string;
    const path = args.path as Path;
    // Which of the two tools an action is taken with follows its `effect`, since a host goes by a tool's hints.
    const found = await effectOf(seat, address, path);
    if (found !== undefined) {
      const destroys = found.effect === 'destroy';
      if (destroys && name === 'act') return refuse({ taken: false, ...refusalOf('What this action does cannot be undone, so it is done with the tool "destroy". Nothing was done.', 'effect') });
      if (!destroys && name === 'destroy') return refuse({ taken: false, ...refusalOf('This action is not one that cannot be undone, so it is done with the tool "act". Nothing was done.', 'effect') });
    }
    let answer = await server.act(seat, {
      address,
      path,
      ...(args.input === undefined ? {} : { input: args.input }),
      ...(args.at === undefined ? {} : { at: args.at as string, last: lastOf }),
    }) as ActAnswer & JsonGroup;
    if (answer.taken === true && answer.changes !== undefined && JSON.stringify(answer).length > most) {
      // The changes are more than a host takes. The action was taken all the same, and the model reads again.
      const { changes: _changes, since: _since, part: _part, cut: _cut, ...rest } = answer;
      answer = rest as ActAnswer & JsonGroup;
    }
    return result(answer, answer.taken !== true);
  };

  const check = async (seat: Seat, args: JsonGroup): Promise<McpResult> => {
    const answer = await server.check(seat, {
      address: args.address as string,
      path: args.path as Path,
      ...(args.input === undefined ? {} : { input: args.input }),
    }) as CheckAnswer & JsonGroup;
    return result(answer, answer.ok !== true);
  };

  // A tool for each action of the map: its name from the template's words and the action's keys, and its arguments the
  // template's values, the rows' ids, and the action's own.
  const mapped = new Map<string, { readonly template: string; readonly key: string; readonly params: readonly string[]; readonly rows: readonly string[]; readonly own: readonly string[]; readonly action: MappedAction }>();
  for (const [template, scene] of Object.entries(options.map?.scenes ?? {})) {
    for (const [key, action] of Object.entries(scene.actions ?? {})) {
      const words = [...template.split('/').filter(part => part !== '' && !/^\{\w+\}$/.test(part)), ...stepsOfKey(key).filter((step): step is string => step !== null)];
      let name = nameOf(words, { longest: 40, dot: false });
      if (mapped.has(name) || ['read', 'act', 'destroy', 'check', 'show'].indexOf(name) >= 0) name = `${name.slice(0, 33)}_${mark(`${template}\u0000${key}`)}`;
      const own = isObject(action.input) && isObject(action.input.properties) ? Object.keys(action.input.properties) : [];
      const taken = new Set(own);
      const free = (wanted: string): string => { let given = wanted; while (taken.has(given)) given = `_${given}`; taken.add(given); return given; };
      const params = (template.match(/\{(\w+)\}/g) ?? []).map(part => free(part.slice(1, -1)));
      const rows = stepsOfKey(key).filter(step => step === null).map((_step, index) => free(index === 0 ? '_id' : `_id${index + 1}`));
      mapped.set(name, { template, key, params, rows, own, action });
      const sceneParams = (template.match(/\{(\w+)\}/g) ?? []).map(part => part.slice(1, -1));
      const properties: { [name: string]: Json } = {};
      params.forEach((param, index) => { properties[param] = { ...(scene.params?.[sceneParams[index] as string] ?? { type: 'string' }), description: `The ${sceneParams[index] as string} in the scene's address, ${template}.` }; });
      rows.forEach(row => { properties[row] = { type: 'string', description: 'The id of a row.' }; });
      const ownSchema = isObject(action.input) ? action.input : {};
      const ownRequired = Array.isArray(ownSchema.required) ? ownSchema.required as Json[] : [];
      tools.push({
        name,
        title: action.title ?? `${key} on ${template}`,
        description: `${action.description ?? `The action ${key} of the scene at ${template}.`}${action.effect === 'destroy' ? ' It cannot be undone.' : ''} The answer says whether it was taken; read the scene to see what it caused.`,
        inputSchema: { ...ownSchema, type: 'object', properties: { ...properties, ...(isObject(ownSchema.properties) ? ownSchema.properties : {}) }, required: [...params, ...rows, ...ownRequired] },
        annotations: action.effect === 'read' ? { readOnlyHint: true, openWorldHint: open } : { readOnlyHint: false, destructiveHint: action.effect === 'destroy', openWorldHint: open },
      });
    }
  }

  /** A call of a tool made from the map, as an act at its scene. */
  const callMapped = async (seat: Seat, tool: typeof mapped extends Map<string, infer T> ? T : never, given: JsonGroup): Promise<McpResult> => {
    const values: { [name: string]: string } = {};
    const sceneParams = (tool.template.match(/\{(\w+)\}/g) ?? []).map(part => part.slice(1, -1));
    for (let index = 0; index < tool.params.length; index++) {
      const value = given[tool.params[index] as string];
      if (typeof value !== 'string' && typeof value !== 'number') return refuse({ taken: false, ...refusalOf(`Give "${tool.params[index] as string}": the ${sceneParams[index] as string} of the scene's address, ${tool.template}.`, 'invalid') });
      values[sceneParams[index] as string] = String(value);
    }
    const ids: string[] = [];
    for (const row of tool.rows) {
      const id = given[row];
      if (typeof id !== 'string' || id === '') return refuse({ taken: false, ...refusalOf(`Give "${row}": the id of the row.`, 'invalid') });
      ids.push(id);
    }
    let row = 0;
    const path = stepsOfKey(tool.key).map(step => step === null ? ids[row++] as string : step);
    const input: { [name: string]: Json } = {};
    for (const name of Object.keys(given)) if (tool.params.indexOf(name) < 0 && tool.rows.indexOf(name) < 0) input[name] = given[name] as Json;
    const answer = await server.act(seat, { address: fillTemplate(tool.template, values), path, input }) as ActAnswer & JsonGroup;
    return result(answer, answer.taken !== true);
  };

  const call = async (seat: Seat, name: string, given: unknown): Promise<McpResult | undefined> => {
    const fromMap = mapped.get(name);
    if (fromMap !== undefined) return callMapped(seat, fromMap, isObject(given) ? given : {});
    const showing = name === 'show' && options.face !== undefined;
    if (name !== 'read' && name !== 'act' && name !== 'destroy' && name !== 'check' && !showing) return undefined;
    const args = given === undefined || given === null ? {} : given;
    // The face that the host draws reads the scene itself; what `show` answers is the model's, the same as a read's.
    if (showing) return isObject(args) && typeof args.address === 'string' && args.address[0] === '/' ? read(seat, { address: args.address }) : refuse(refusalOf('Give "address": the address of a scene, a string that starts with "/".', 'invalid'));
    const problem = isObject(args) ? misfit(name, args) : 'The arguments are an object.';
    if (problem !== undefined) {
      const refusal = refusalOf(problem, 'invalid');
      return refuse(name === 'read' ? refusal : name === 'check' ? { ok: false, ...refusal } : { taken: false, ...refusal });
    }
    if (name === 'read') return read(seat, args as JsonGroup);
    if (name === 'check') return check(seat, args as JsonGroup);
    return act(seat, name as 'act' | 'destroy', args as JsonGroup);
  };

  return { tools, call, handle: (seat, message, peer) => handleMessage(seat, message, { tools, call, options, instructions, peer }) };
}

type Handling<Seat> = {
  readonly tools: readonly McpTool[];
  readonly call: (seat: Seat, name: string, args: unknown) => Promise<McpResult | undefined>;
  readonly options: McpOptions<Seat>;
  readonly instructions: string;
  readonly peer: Peer | undefined;
};

/** What the server says it offers: tools, and the face as a resource where it has one. */
const capabilitiesOf = <Seat>(handling: Handling<Seat>): JsonGroup => handling.options.face === undefined ? { tools: {} } : { tools: {}, resources: {} };

/** Whether capabilities say the client takes a form to show the person (an empty `elicitation` is a form). */
const asksForms = (capabilities: Json | undefined): boolean => {
  if (!isObject(capabilities) || !isObject(capabilities.elicitation)) return false;
  const modes = capabilities.elicitation;
  return Object.keys(modes).length === 0 || isObject(modes.form);
};

/** The answers a call was given so far, carried in `requestState` between its runs. Read leniently: a state this server did not write holds none. */
const answersIn = (state: Json | undefined): { [key: string]: Reply } => {
  if (typeof state !== 'string') return {};
  try {
    const read = JSON.parse(state) as unknown;
    return isObject(read) && isObject(read.answers) ? read.answers as unknown as { [key: string]: Reply } : {};
  } catch {
    return {};
  }
};

const replyOf = (given: Json | undefined): Reply => {
  if (!isObject(given)) return { action: 'cancel' };
  const action = given.action === 'accept' || given.action === 'decline' ? given.action : 'cancel';
  return action === 'accept' && isObject(given.content) ? { action, content: given.content } : { action };
};

const VERSION = 'io.modelcontextprotocol/protocolVersion';
const CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities';
const SERVER = 'io.modelcontextprotocol/serverInfo';
/** How long a client may keep the list of tools and what the server says of itself: an hour. Neither changes while the server runs. */
const KEPT = 3600000;

/**
 * One message of the protocol. A client of a revision with no handshake says its revision in every request, and is
 * answered as that revision asks. A client of an earlier revision opens with `initialize`, and is answered as its
 * revision asks. Nothing is remembered from one message to the next in either case.
 */
async function handleMessage<Seat>(seat: Seat, message: Json, handling: Handling<Seat>): Promise<Json | undefined> {
  if (!isObject(message)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'A message is a JSON object.' } };
  const { id, method } = message;
  // A notification asks for no answer, and neither does an answer to something this server never asked.
  if (id === undefined || id === null || typeof method !== 'string') return undefined;
  const fail = (code: number, text: string, data?: Json): Json => ({ jsonrpc: '2.0', id, error: { code, message: text, ...(data === undefined ? {} : { data }) } });
  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const info: JsonGroup = { name: handling.options.name, ...(handling.options.title === undefined ? {} : { title: handling.options.title }), version: handling.options.version };

  const asked = meta[VERSION];
  const modern = asked !== undefined;
  if (modern) {
    if (typeof asked !== 'string' || STATELESS.indexOf(asked) < 0) return fail(-32022, 'Unsupported protocol version', { supported: [...REVISIONS], requested: typeof asked === 'string' ? asked : JSON.stringify(asked) });
    if (!isObject(meta[CAPABILITIES])) return fail(-32602, `Invalid params: a request says the client's capabilities in _meta, under ${JSON.stringify(CAPABILITIES)}.`);
  }
  /** A result as the client's revision has it: one with no handshake names its kind and the server in every result. */
  const done = (result: JsonGroup): Json => ({ jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result, _meta: { [SERVER]: info } } : result });

  switch (method) {
    case 'initialize': {
      if (modern) return fail(-32601, 'This revision has no initialize: every request says its revision itself.');
      const wanted = params.protocolVersion;
      const legacy = REVISIONS.filter(revision => STATELESS.indexOf(revision) < 0);
      const revision = typeof wanted === 'string' && legacy.indexOf(wanted) >= 0 ? wanted : legacy[0] as string;
      return done({ protocolVersion: revision, capabilities: capabilitiesOf(handling), serverInfo: info, instructions: handling.instructions });
    }
    case 'ping':
      return done({});
    case 'server/discover':
      if (!modern) return fail(-32602, `Invalid params: a request says its revision in _meta, under ${JSON.stringify(VERSION)}.`);
      return done({ supportedVersions: [...REVISIONS], capabilities: capabilitiesOf(handling), instructions: handling.instructions, ttlMs: KEPT, cacheScope: 'public' });
    case 'tools/list':
      return done({ tools: handling.tools as unknown as Json, ...(modern ? { ttlMs: KEPT, cacheScope: 'public' } : {}) });
    case 'resources/list':
      return done({ resources: handling.options.face === undefined ? [] : [{ uri: FACE_URI, name: 'face', title: 'The scene, drawn', description: 'The page that draws a scene for the person, where they use its actions themselves.', mimeType: FACE_TYPE }], ...(modern ? { ttlMs: KEPT, cacheScope: 'public' } : {}) });
    case 'resources/read': {
      if (params.uri !== FACE_URI || handling.options.face === undefined) return fail(-32002, `Resource not found: ${typeof params.uri === 'string' ? params.uri : JSON.stringify(params.uri)}`);
      return done({ contents: [{ uri: FACE_URI, mimeType: FACE_TYPE, text: handling.options.face, _meta: { ui: { prefersBorder: true } } }] });
    }
    case 'tools/call': {
      if (typeof params.name !== 'string') return fail(-32602, 'Invalid params for tools/call: \'name\' must be a string');
      if (params.arguments !== undefined && !isObject(params.arguments)) return fail(-32602, 'Invalid params for tools/call: \'arguments\' must be an object');
      // Where the client can be asked, the app is given `ask` through the seat. A client of revision 2026-07-28 is asked
      // by answering `input_required` and is sent back with the answers, so the call is run again with all of them.
      const { asking } = handling.options;
      const answers = modern ? { ...answersIn(params.requestState), ...Object.fromEntries(Object.entries(isObject(params.inputResponses) ? params.inputResponses : {}).map(([key, given]) => [key, replyOf(given)])) } : {};
      let asked = 0;
      let ask: Ask | undefined;
      if (asking !== undefined && modern && asksForms(meta[CAPABILITIES])) {
        ask = async question => {
          const key = question.key ?? `question-${++asked}`;
          const answer = answers[key];
          if (answer !== undefined) return answer;
          throw new InputRequired(key, question);
        };
      } else if (asking !== undefined && !modern && handling.peer !== undefined && asksForms(handling.peer.capabilities)) {
        const peer = handling.peer;
        ask = async question => {
          try {
            return replyOf(await peer.request('elicitation/create', { message: question.message, requestedSchema: question.requestedSchema }));
          } catch {
            return { action: 'cancel' };
          }
        };
      }
      const asSeat = asking !== undefined && ask !== undefined ? asking(seat, ask) : seat;
      let answered: McpResult | undefined;
      try {
        answered = await handling.call(asSeat, params.name, params.arguments);
      } catch (error) {
        if (isInputRequired(error)) {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              resultType: 'input_required',
              inputRequests: { [error.key]: { method: 'elicitation/create', params: { mode: 'form', message: error.question.message, requestedSchema: error.question.requestedSchema } } },
              requestState: JSON.stringify({ answers }),
              _meta: { [SERVER]: info },
            },
          };
        }
        return fail(-32603, error instanceof Error ? error.message : 'The server failed.');
      }
      if (answered === undefined) return fail(-32602, `Unknown tool: ${params.name}`);
      return done(answered as unknown as JsonGroup);
    }
    default:
      return fail(-32601, `Method not found: ${method}`);
  }
}
