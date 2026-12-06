import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

function startInspector(args: string[], env?: NodeJS.ProcessEnv) {
  const group = process.platform !== 'win32';
  const child = spawn('npm', [
    'exec', '--yes', '--package=@modelcontextprotocol/inspector@2.18.0', '--', 'mcp-inspector', '--web', ...args,
  ], { stdio: env ? ['ignore', 'pipe', 'ignore'] : 'inherit', detached: group, env });
  function stop(signal: NodeJS.Signals): void {
    if (!child.pid) return;
    try {
      if (group) process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  }
  return { child, stop };
}

/** Inspector owns its local stdio server. End the entire session when Libretto is interrupted. */
export async function inspectMcp(args: string[]): Promise<number> {
  const { child, stop } = startInspector(args);
  const interrupt = () => stop('SIGINT');
  const terminate = () => stop('SIGTERM');
  process.on('SIGINT', interrupt).on('SIGTERM', terminate);
  try {
    return await new Promise<number>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 143)));
    });
  } finally {
    process.off('SIGINT', interrupt).off('SIGTERM', terminate);
    stop('SIGTERM');
  }
}

async function unusedPort(): Promise<number> {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  if (address === null || typeof address === 'string') throw new Error('Could not reserve an Inspector port.');
  return address.port;
}

/** Opens the same Inspector as the CLI, with a session owned by the local showcase. */
export function localInspector() {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let running: Promise<{ origin: string; token: string }> | undefined;

  async function launch(ended: () => void): Promise<{ origin: string; token: string }> {
    const port = await unusedPort();
    const directory = await mkdtemp(join(tmpdir(), 'libretto-inspector-'));
    try {
      signal.throwIfAborted();
      const origin = 'http://127.0.0.1:' + port;
      const token = randomBytes(32).toString('hex');
      const { child, stop } = startInspector([], {
        ...process.env,
        HOST: '127.0.0.1',
        CLIENT_PORT: String(port),
        MCP_SANDBOX_PORT: '0',
        MCP_APP_ORIGIN_PORT: '0',
        MCP_AUTO_OPEN_ENABLED: 'false',
        MCP_INSPECTOR_API_TOKEN: token,
        MCP_INSPECTOR_SECRET_STORE: 'memory',
        MCP_STORAGE_DIR: directory,
        MCP_CATALOG_PATH: '',
        INSPECTOR_TLS_KEY_PATH: '',
        INSPECTOR_TLS_CERT_PATH: '',
        DANGEROUSLY_OMIT_AUTH: 'false',
      });
      const terminate = () => stop('SIGTERM');
      signal.addEventListener('abort', terminate, { once: true });
      child.once('close', () => {
        ended();
        signal.removeEventListener('abort', terminate);
        void rm(directory, { recursive: true, force: true }).catch(error => process.stderr.write(String(error) + '\n'));
      });
      const lines = createInterface({ input: child.stdout! });
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('MCP Inspector did not start within 60 seconds.')), 60_000);
          const finish = (error?: Error) => {
            clearTimeout(timer);
            if (error) reject(error);
            else resolve();
          };
          child.once('error', finish);
          child.once('close', code => finish(new Error('MCP Inspector stopped during startup (exit ' + code + ').')));
          lines.on('line', line => {
            if (line.trim() === origin + '?MCP_INSPECTOR_API_TOKEN=' + token) finish();
          });
        });
        return { origin, token };
      } catch (error) {
        terminate();
        throw error;
      }
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  return {
    async urlFor(endpoint: string): Promise<string> {
      signal.throwIfAborted();
      const session: Promise<{ origin: string; token: string }> = running ??= launch(() => {
        if (running === session) running = undefined;
      });
      try {
        const { origin, token } = await session;
        signal.throwIfAborted();
        const url = new URL(origin);
        url.search = new URLSearchParams({
          MCP_INSPECTOR_API_TOKEN: token, serverUrl: endpoint, transport: 'http', autoConnect: token,
        }).toString();
        return url.href;
      } catch (error) {
        if (running === session) running = undefined;
        throw error;
      }
    },
    close() { lifetime.abort(); },
  };
}
