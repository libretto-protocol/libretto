import { spawn } from 'node:child_process';

/** Inspector owns its local stdio server. End the entire session when Libretto is interrupted. */
export async function inspectMcp(args: string[]): Promise<number> {
  const group = process.platform !== 'win32';
  const child = spawn('npm', [
    'exec', '--yes', '--package=@modelcontextprotocol/inspector@2.18.0', '--', 'mcp-inspector', '--web', ...args,
  ], { stdio: 'inherit', detached: group });
  function stop(signal: NodeJS.Signals): void {
    if (!child.pid) return;
    try {
      if (group) process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  }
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
