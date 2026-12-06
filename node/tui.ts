import { emitKeypressEvents, type Key } from 'node:readline';
import { Tui, type CollapseMode, type SessionApp } from '../terminal/index.ts';

/** Attach a TUI session to the process's terminal and restore it on every exit path. */
export async function runTui<Context>(app: SessionApp<Context>, context: Context, address: string | undefined,
  onReload: (reload: () => void) => void, refresh?: () => Promise<void>, collapsed?: CollapseMode): Promise<void> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('The TUI needs an interactive terminal. Use engage cli for piped input.');
  const raw = stdin.isRaw;
  const color = process.env.NO_COLOR === undefined && stdout.hasColors();
  const on = color ? (stdout.hasColors(256) ? '\x1b[48;5;237;38;5;255m' : '\x1b[100;97m') : '\x1b[4m';
  const off = color ? '\x1b[39;49m' : '\x1b[24m';
  const highlight = (before: string, selected: string, after: string) => before + on + selected + off + after;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished!: () => void;
  const done = new Promise<void>(resolve => { finished = resolve; });
  const draw = () => {
    if (!tui.running) { finished(); return; }
    const frame = tui.frame(stdout.rows || 24, stdout.columns || 80, highlight);
    stdout.write('\x1b[H' + frame.map(line => '\x1b[2K' + line).join('\r\n') + '\x1b[J');
  };
  const tui = new Tui(app, context, draw, collapsed);
  const stop = () => tui.close();
  const restore = () => {
    stdin.setRawMode(raw);
    stdout.write('\x1b[?7h\x1b[?25h\x1b[?1049l');
  };
  const press = (text: string | undefined, key: Key) => {
    if (key.ctrl && (key.name === 'c' || key.name === 'd')) return stop();
    if (key.ctrl && key.name === 't') { void tui.key({ name: 'cycle', shift: !!key.shift }); return; }
    // Raw terminals send LF for Ctrl+J and CR for the Return key.
    if (tui.inTalk && text === '\n') { void tui.key({ name: 'scrolldown' }); return; }
    if (key.ctrl && (key.name === 'j' || key.name === 'k')) { void tui.key({ name: key.name === 'j' ? 'scrolldown' : 'scrollup' }); return; }
    if (key.ctrl || (key.meta && key.name !== 'escape')) return;
    const name = key.name === 'return' ? 'enter' : key.name ?? '';
    const typed = text && !/[\x00-\x1f\x7f-\x9f]/.test(text) ? text : undefined;
    void tui.key({ name, shift: !!key.shift, ...(typed && { text: typed }) });
  };
  emitKeypressEvents(stdin);
  process.once('exit', restore);
  try {
    stdin.setRawMode(true);
    stdout.write('\x1b[?1049h\x1b[?25l\x1b[?7l');
    stdin.on('keypress', press).once('end', stop).resume();
    stdout.on('resize', draw);
    process.once('SIGTERM', stop).once('SIGINT', stop);
    onReload(() => { if (tui.running && tui.address) void tui.open(tui.address).catch(error => tui.report(String(error))); });
    const poll = async () => {
      try { await refresh?.(); } catch (error) { tui.report(String(error)); }
      if (tui.running) timer = setTimeout(poll, 1000);
    };
    const opened = address ? tui.open(address) : tui.key({ name: 'o', text: 'o' });
    await Promise.race([opened, done]);
    if (tui.running && refresh) timer = setTimeout(poll, 1000);
    await done;
  } finally {
    clearTimeout(timer);
    tui.close(); stdin.off('keypress', press).off('end', stop).pause(); stdout.off('resize', draw);
    process.off('SIGTERM', stop).off('SIGINT', stop).off('exit', restore);
    restore();
  }
}
