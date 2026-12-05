/**
 * The reader's half of the binding for the Model Context Protocol (bindings/mcp.md section 7b): the three functions
 * of a server, asked of a server that speaks that protocol, through its four fixed tools. It is to `mcp` what
 * `httpSeated` is to `http`, so a reader, the terminal face among them, reads an app through the door a model uses.
 *
 * It knows no transport. A `Wire` sends one message and hands over each message that comes; a process's input and
 * output is one (`startProgram` of `@viliai/libretto/stdio`), and so is a server in the same process.
 *
 * It speaks both eras of that protocol (section 8). Where the server asks the person something while a call runs
 * (section 7a), `ask` answers it: sent as a request of the server's in the earlier revisions, and as an answer of
 * `input_required`, after which the call is made again, in revision 2026-07-28.
 */
import type { Question, Reply } from './mcp.ts';
import type { ActAnswer, CheckAnswer, Json, JsonGroup, ReadAnswer, Seated } from './types.ts';

/** How messages travel: one sent, and each that comes handed over. `closed` is told when no more will come. */
export type Wire = {
  readonly send: (message: JsonGroup) => void;
  readonly listen: (take: (message: JsonGroup) => void, closed?: () => void) => void;
};

export type McpSeatedOptions = {
  /**
   * The revision to speak. `2025-11-25` where it is not given: the latest that opens with a handshake and keeps a
   * connection, over which a server can ask the person something in the middle of a call. `2026-07-28` has no
   * handshake, and a call that asks is made again with the answer.
   */
  readonly revision?: string;
  /** What the client says it is. */
  readonly client?: { readonly name: string; readonly version: string };
  /** Answers a question for the person. Without it the client says it cannot be asked, and a server does not ask. */
  readonly ask?: (question: Question) => Promise<Reply>;
};

const VERSION = 'io.modelcontextprotocol/protocolVersion';
const CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities';
const CLIENT = 'io.modelcontextprotocol/clientInfo';
/** How many times one call is made again for the person's answers before it is given up. */
const ROUNDS = 8;

const isObject = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);
const broken = (sentence: string): JsonGroup => ({ sentence, code: 'broken' });

/** The three functions of a server, asked over the Model Context Protocol. */
export function mcpSeated(wire: Wire, options: McpSeatedOptions = {}): Seated {
  const revision = options.revision ?? '2025-11-25';
  const stateless = revision >= '2026-07-28';
  const client = options.client ?? { name: 'libretto-reader', version: '0.1.0' };
  const { ask } = options;

  // The requests that wait for their answers, by their ids.
  const waiting = new Map<number, { resolve: (message: JsonGroup) => void; reject: (error: Error) => void }>();
  let sent = 0;
  let gone = false;

  const request = (method: string, params: JsonGroup): Promise<JsonGroup> => new Promise((resolve, reject) => {
    if (gone) return reject(new Error('The server is gone.'));
    const id = ++sent;
    waiting.set(id, { resolve, reject });
    wire.send({ jsonrpc: '2.0', id, method, params });
  });

  /** A request the server makes of the client: a question for the person, or a ping. */
  const serve = async (id: Json, method: string, params: JsonGroup): Promise<void> => {
    if (method === 'ping') return wire.send({ jsonrpc: '2.0', id, result: {} });
    if (method === 'elicitation/create' && ask !== undefined) {
      let reply: Reply;
      try {
        reply = await ask({ message: typeof params.message === 'string' ? params.message : '', requestedSchema: isObject(params.requestedSchema) ? params.requestedSchema : { type: 'object', properties: {} } });
      } catch {
        reply = { action: 'cancel' };
      }
      return wire.send({ jsonrpc: '2.0', id, result: reply as unknown as JsonGroup });
    }
    wire.send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  };

  wire.listen(message => {
    if (!isObject(message)) return;
    const { id, method } = message;
    if (typeof method === 'string') {
      // A notification asks for no answer.
      if (id !== undefined && id !== null) void serve(id, method, isObject(message.params) ? message.params : {});
      return;
    }
    const waiter = typeof id === 'number' ? waiting.get(id) : undefined;
    if (waiter === undefined) return;
    waiting.delete(id as number);
    waiter.resolve(message);
  }, () => {
    gone = true;
    for (const waiter of waiting.values()) waiter.reject(new Error('The server went away before it answered.'));
    waiting.clear();
  });

  // The earlier revisions open with a handshake, made once, before the first call.
  let ready: Promise<void> | undefined;
  const begin = (): Promise<void> => {
    if (stateless) return Promise.resolve();
    ready ??= request('initialize', {
      protocolVersion: revision,
      capabilities: ask === undefined ? {} : { elicitation: {} },
      clientInfo: client,
    }).then(answer => {
      if (isObject(answer.error)) throw new Error(typeof answer.error.message === 'string' ? answer.error.message : 'The server refused to begin.');
      wire.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    });
    return ready;
  };

  const meta = (): JsonGroup => ({ [VERSION]: revision, [CAPABILITIES]: ask === undefined ? {} : { elicitation: { form: {} } }, [CLIENT]: client });

  /** One call of a tool, made again with the person's answers for as long as the server asks for them. */
  const call = async (name: string, args: JsonGroup): Promise<JsonGroup> => {
    try {
      await begin();
      let more: JsonGroup = {};
      for (let round = 0; round < ROUNDS; round++) {
        const answer = await request('tools/call', { ...(stateless ? { _meta: meta() } : {}), name, arguments: args, ...more });
        if (isObject(answer.error)) return broken(typeof answer.error.message === 'string' ? answer.error.message : 'The server failed.');
        const result = answer.result;
        if (!isObject(result)) return broken('The server answered a call with no result.');
        if (result.resultType === 'input_required') {
          const asked = isObject(result.inputRequests) ? result.inputRequests : {};
          const responses: { [key: string]: Json } = {};
          for (const [key, each] of Object.entries(asked)) {
            const params = isObject(each) && isObject(each.params) ? each.params : {};
            let reply: Reply = { action: 'cancel' };
            if (ask !== undefined && isObject(each) && each.method === 'elicitation/create') {
              try {
                reply = await ask({ key, message: typeof params.message === 'string' ? params.message : '', requestedSchema: isObject(params.requestedSchema) ? params.requestedSchema : { type: 'object', properties: {} } });
              } catch { /* an answer that could not be had is no answer */ }
            }
            responses[key] = reply as unknown as Json;
          }
          more = { inputResponses: responses, ...(typeof result.requestState === 'string' ? { requestState: result.requestState } : {}) };
          continue;
        }
        return answerOf(result);
      }
      return broken('The server went on asking, and the call was given up.');
    } catch (error) {
      return broken(error instanceof Error ? error.message : 'The server could not be reached.');
    }
  };

  return seatedOverTools(call);
}

/**
 * What a call of a tool answered, as the protocol's answer: its structured content, or the same JSON in its text for a
 * server that gives it as text alone.
 */
export function answerOf(result: JsonGroup): JsonGroup {
  if (isObject(result.structuredContent)) return result.structuredContent;
  const text = Array.isArray(result.content) && isObject(result.content[0]) ? result.content[0].text : undefined;
  try {
    const read = JSON.parse(typeof text === 'string' ? text : '') as unknown;
    if (isObject(read)) return read;
  } catch { /* said below */ }
  return broken('The server answered a call with nothing of the protocol.');
}

/**
 * The three functions of a server, made of calls of the binding's four fixed tools, however a call travels: over a
 * connection of the protocol (`mcpSeated`), or through the host of a page drawn in a conversation (web/app.ts).
 */
export function seatedOverTools(call: (name: string, args: JsonGroup) => Promise<JsonGroup>): Seated {
  return {
    read: async asked => await call('read', {
      address: asked.address,
      ...(asked.since === undefined ? {} : { since: asked.since }),
      ...(asked.wait === undefined ? {} : { wait: asked.wait }),
      ...(asked.settled === undefined ? {} : { settled: asked.settled }),
      ...(asked.part === undefined ? {} : { part: asked.part as Json }),
      ...(asked.last === undefined ? {} : { last: asked.last }),
    }) as ReadAnswer,
    act: async asked => {
      const args: JsonGroup = { address: asked.address, path: asked.path as Json, ...(asked.input === undefined ? {} : { input: asked.input }), ...(asked.at === undefined ? {} : { at: asked.at }) };
      let given = await call('act', args);
      // An action that cannot be undone has a tool of its own, and the first says so without doing anything.
      if (given.taken !== true && given.code === 'effect') given = await call('destroy', args);
      return (given.taken === true ? given : { taken: false, ...given }) as ActAnswer;
    },
    check: async asked => {
      const given = await call('check', { address: asked.address, path: asked.path as Json, ...(asked.input === undefined ? {} : { input: asked.input }) });
      return (given.ok === true ? given : { ok: false, ...given }) as CheckAnswer;
    },
  };
}
