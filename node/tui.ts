import { emitKeypressEvents, type Key } from 'node:readline';
import { styledRuns, type Line } from '../terminal/conversation-pane.ts';
import { deletionKey } from '../terminal/edit-line.ts';
import { Tui, type CollapseMode, type SessionApp, type TuiPresenter } from '../terminal/index.ts';

/** Attach a TUI session to the process's terminal and restore it on every exit path. */
export async function runTui<Context>(app: SessionApp<Context>, context: Context, address: string | undefined, presenter: TuiPresenter,
  onReload: (reload: () => void) => void, refresh?: () => Promise<void>, collapsed?: CollapseMode): Promise<void> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('The TUI needs an interactive terminal. Use engage cli for piped input.');
  const raw = stdin.isRaw;
  // Ask for distinct modified keys only while this alternate screen is active.
  const xtermModifiers = process.env.TERM !== 'xterm-kitty';
  const keyboardOn = (xtermModifiers ? '\x1b[>4;2m' : '') + '\x1b[>1u';
  const keyboardOff = '\x1b[<u' + (xtermModifiers ? '\x1b[>4m' : '');
  const color = process.env.NO_COLOR === undefined && stdout.hasColors();
  const on = color ? (stdout.hasColors(256) ? '\x1b[48;5;237;38;5;255m' : '\x1b[100;97m') : '\x1b[4m';
  const current = color ? '\x1b[44;97m' : '\x1b[7m';
  const styles = { heading: '\x1b[1m', label: '\x1b[90m', link: '\x1b[94m', button: '\x1b[36m', disabled: '\x1b[2m', focus: on, current, 'current-focus': current + '\x1b[4m' };
  const paint = (line: Line) => styledRuns(line).map(({ text, tone }) =>
    tone && (color || tone === 'focus' || tone === 'current' || tone === 'current-focus') ? styles[tone] + text + '\x1b[0m' : text).join('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished!: () => void;
  const done = new Promise<void>(resolve => { finished = resolve; });
  const draw = () => {
    if (!tui.running) { finished(); return; }
    const frame = tui.frame(stdout.rows || 24, stdout.columns || 80, undefined, paint);
    stdout.write('\x1b[H' + frame.map(line => '\x1b[2K' + line).join('\r\n') + '\x1b[J');
  };
  const tui = new Tui(app, context, draw, presenter, collapsed);
  const stop = () => tui.close();
  const restore = () => {
    stdin.setRawMode(raw);
    stdout.write(keyboardOff + '\x1b[?7h\x1b[?25h\x1b[?1049l');
  };
  let modifiedPrefix = '';
  const press = (text: string | undefined, key: Key) => {
    // Readline emits the final code point of xterm modifyOtherKeys as separate keypresses.
    let sequence = key.sequence ?? '';
    if (/^\x1b\[27;[2-8];$/.test(sequence)) { modifiedPrefix = sequence; return; }
    if (modifiedPrefix) {
      if (/^\d$/.test(sequence) && modifiedPrefix.length < 15) { modifiedPrefix += sequence; return; }
      if (sequence === '~') sequence = modifiedPrefix + sequence;
      modifiedPrefix = '';
    }
    const csi = /^\x1b\[(\d+)(?:;(\d+))?u$/.exec(sequence);
    const xterm = /^\x1b\[27;([2-8]);(\d+)~$/.exec(sequence);
    if (csi || xterm) {
      const code = Number(csi ? csi[1] : xterm![2]);
      const mods = Number(csi ? csi[2] ?? 1 : xterm![1]) - 1;
      const special: Record<number, string> = { 8: 'backspace', 9: 'tab', 13: 'return', 27: 'escape', 127: 'backspace', 57414: 'return' };
      const printable = code >= 32 && code < 127 ? String.fromCharCode(code)
        : code >= 57399 && code <= 57408 ? String(code - 57399) : undefined;
      const name = special[code] ?? printable?.toLowerCase();
      if (!name || (mods & ~(1 | 4 | 64 | 128))) return;
      key = { name, ctrl: !!(mods & 4), shift: !!(mods & 1) };
      text = special[code] ? undefined : printable;
    }
    if (sequence === '\x00') { void tui.key({ name: 'pane', pane: 2 }); return; }
    if (key.ctrl && key.name === 'return') { void tui.key({ name: 'send' }); return; }
    if (tui.editing && key.ctrl) {
      const deletion = deletionKey(key.name ?? '', !!key.shift);
      if (deletion) { void tui.key({ name: deletion }); return; }
    }
    if (key.ctrl && (key.name === 'c' || key.name === 'd')) return stop();
    if (key.ctrl && key.name && /^[1-9]$/.test(key.name)) { void tui.key({ name: 'pane', pane: Number(key.name) }); return; }
    if (key.ctrl && (key.name === 't' || key.name === 'r')) {
      void tui.key({ name: 'cycle', shift: key.name === 'r' || !!key.shift });
      return;
    }
    // Raw terminals send LF for Ctrl+J and CR for the Return key.
    if (tui.inConversation && text === '\n') { void tui.key({ name: 'scrolldown' }); return; }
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
    stdout.write('\x1b[?1049h\x1b[?25l\x1b[?7l' + keyboardOn);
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
