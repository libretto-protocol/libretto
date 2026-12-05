/**
 * Libretto in React: one hook, `useScene(address)`, over the library's `Reader`.
 *
 * It reads the scene once, then keeps a read open so that the tree follows the server: a change made through any
 * other door, or by the server itself (a reply written word by word), shows here without a refetch. An act sends the
 * version it was chosen on, and its answer brings the changes back, which the reader applies. Every change gives a new
 * tree that shares what did not change with the one before, so a component given an unchanged part of the tree can be
 * skipped by `memo`.
 */
import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Reader, httpSeated, type ActAnswer, type CheckAnswer, type HttpRequest, type Json, type JsonGroup, type Path, type Seated } from '@viliai/libretto';

/** An action as it sits in a tree (spec 3.4). */
export type Action = {
  readonly $: 'action';
  readonly title?: string;
  readonly description?: string;
  readonly input?: JsonGroup;
  readonly effect?: 'read' | 'destroy';
  readonly off?: string;
};
/** A link to another scene (spec 7.5). */
export type Link = { readonly $: 'link'; readonly to: string };

/** Who this app reads the shop as. A real app sends its own credential here. */
const AUTHORIZATION = 'Bearer customer';

/** The shop is reached under /api, as an app's own backend would be. */
export function overHttp(signal: AbortSignal): Seated {
  return httpSeated(async (request: HttpRequest) => {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) if (value !== undefined) headers[name] = value;
    const response = await fetch(`/api${request.target}`, { method: request.method, headers, body: request.body, cache: 'no-store', signal });
    return { status: response.status, headers: {}, body: await response.text() };
  }, { authorization: AUTHORIZATION });
}

/**
 * How the app reaches the server: for each scene, its three functions. Over HTTP where nothing else is given; a page
 * that runs the server itself, as the showcase does, gives them directly.
 */
export type Connect = (signal: AbortSignal) => Seated;
const ConnectContext = createContext<Connect>(overHttp);
export const LibrettoProvider = ({ connect, children }: { connect: Connect; children: ReactNode }) =>
  createElement(ConnectContext.Provider, { value: connect }, children);

export type Scene<T> = {
  /** The tree, or undefined until it is read. */
  readonly tree: T | undefined;
  /** Where the reader is now: another address once an act or a read moved it. */
  readonly address: string;
  /** More is coming (spec 6.4), such as a reply being written. */
  readonly busy: boolean;
  /** Why the scene cannot be read, as the server said it. */
  readonly refusal: string | undefined;
  /** Takes an action by its path. The answer is the protocol's, a refusal included. */
  readonly act: (path: Path, input?: Json) => Promise<ActAnswer>;
  /** Asks what an act would be answered, and does nothing: for a form while it is typed. */
  readonly check: (path: Path, input?: Json) => Promise<CheckAnswer>;
};

/** A scene, read and followed while the component is mounted. */
export function useScene<T>(address: string): Scene<T> {
  const [state, setState] = useState<{ tree: T | undefined; address: string; busy: boolean; refusal: string | undefined }>({ tree: undefined, address, busy: false, refusal: undefined });
  const readerRef = useRef<Reader | undefined>(undefined);
  const connect = useContext(ConnectContext);

  useEffect(() => {
    const abort = new AbortController();
    const reader = new Reader(connect(abort.signal), address);
    readerRef.current = reader;
    setState({ tree: undefined, address, busy: false, refusal: undefined });
    void (async () => {
      // The first read answers at once; every later one is held until the scene changes.
      for (let first = true; !abort.signal.aborted; first = false) {
        const seen = await reader.read(first ? {} : { wait: 25 });
        if (abort.signal.aborted) return;
        setState({ tree: reader.tree as T | undefined, address: reader.address, busy: reader.busy, refusal: seen.refusal?.sentence });
        if (seen.refusal !== undefined) return;
      }
    })().catch((error: unknown) => {
      if (!abort.signal.aborted) setState(was => ({ ...was, refusal: error instanceof Error ? error.message : 'The scene could not be read.' }));
    });
    return () => abort.abort();
  }, [address, connect]);

  const act = useCallback(async (path: Path, input?: Json) => {
    const reader = readerRef.current as Reader;
    const answer = await reader.act(path, input);
    setState(was => ({ ...was, tree: reader.tree as T | undefined, address: reader.address, busy: reader.busy }));
    return answer;
  }, []);
  const check = useCallback((path: Path, input?: Json) => (readerRef.current as Reader).check(path, input), []);

  return { ...state, act, check };
}

/** The choices of a string argument, from its schema's `oneOf` or `enum` (spec 3.4). */
export function choicesOf(action: Action | undefined, argument: string): Array<{ value: string; title: string }> {
  const schema = (action?.input?.properties as Record<string, JsonGroup> | undefined)?.[argument];
  if (Array.isArray(schema?.oneOf)) return (schema.oneOf as JsonGroup[]).map(each => ({ value: String(each.const), title: String(each.title ?? each.const) }));
  if (Array.isArray(schema?.enum)) return (schema.enum as Json[]).map(each => ({ value: String(each), title: String(each) }));
  return [];
}
