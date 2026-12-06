import { socketOf } from '../src/bindings.ts';
import { httpTarget } from '../src/target.ts';

export type Transport =
  | { kind: 'http'; url: string }
  | { kind: 'socket'; url: string; socket: string; path: string }
  | { kind: 'stdio'; command: readonly string[] };

export function transportOf(target: string | number): Transport {
  if (target === 'stdio' || target === 'stdio://') return { kind: 'stdio', command: [] };
  if (typeof target === 'string' && target.startsWith('stdio://')) {
    const command = target.slice('stdio://'.length).trim();
    if (!command) throw new Error('Give a stdio command or use stdio alone.');
    return { kind: 'stdio', command: command.split(/\s+/) };
  }
  const url = httpTarget(target);
  const socket = socketOf(url);
  if (socket) return { kind: 'socket', url, ...socket };
  return { kind: 'http', url: new URL(url).href };
}

/** The address of an HTTP listener. Queries belong to requests. */
export function listenPlace(transport: Exclude<Transport, { kind: 'stdio' }>) {
  if (/[?#]/.test(transport.url)) throw new Error('A listener URL takes a path without a query or fragment.');
  if (transport.kind === 'socket') return { socket: transport.socket, path: transport.path.replace(/\/$/, '') };
  const url = new URL(transport.url);
  if (url.protocol !== 'http:' || url.username || url.password) throw new Error('Listen on a plain HTTP URL without credentials.');
  return { host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 80), path: url.pathname.replace(/\/$/, '') };
}
