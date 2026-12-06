import { emitKeypressEvents, type Key } from 'node:readline';
import { styledRuns, type Line } from '../terminal/talk-pane.ts';
import { deletionKey } from '../terminal/edit-line.ts';
import { Tui, type CollapseMode, type SessionApp } from '../terminal/index.ts';

/** Attach a TUI session to the process's terminal and restore it on every exit path. */
export async function runTui<Context>(app: SessionApp<Context>, context: Context, address: string | undefined,
  onReload: (reload: () => void) => void, refresh?: () => Promise<void>, collapsed?: CollapseMode): Promise<void> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('The TUI needs an interactive terminal. Use engage cli for piped input.');
  const raw = stdin.isRaw;
  const color = process.env.NO_COLOR === undefined && stdout.hasColors();
  const on = color ? (stdout.hasColors(256) ? '\x1b[48;5;237;38;5;255m' : '\x1b[100;97m') : '\x1b[4m';
  const styles = { heading: '\x1b[1m', label: '\x1b[90m', link: '\x1b[94m', button: '\x1b[36m', disabled: '\x1b[2m', focus: on };
  const paint = (line: Line) => styledRuns(line).map(({ text, tone }) =>
    tone && (color || tone === 'focus') ? styles[tone] + text + '\x1b[0m' : text).join('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished!: () => void;
  const done = new Promise<void>(resolve => { finished = resolve; });
  const draw = () => {
    if (!tui.running) { finished(); return; }
    const frame = tui.frame(stdout.rows || 24, stdout.columns || 80, undefined, paint);
    stdout.write('\x1b[H' + frame.map(line => '\x1b[2K' + line).join('\r\n') + '\x1b[J');
  };
  const tui = new Tui(app, context, draw, collapsed);
  const stop = () => tui.close();
  const restore = () => {
    stdin.setRawMode(raw);
    stdout.write('\x1b[?7h\x1b[?25h\x1b[?1049l');
  };
  let modifiedPrefix = '';
  const press = (text: string | undefined, key: Key) => {
    // Readline emits the final code point of xterm modifyOtherKeys as separate keypresses.
    let sequence = key.sequence ?? '';
    if (/^\x1b\[27;[56];$/.test(sequence)) { modifiedPrefix = sequence; return; }
    if (modifiedPrefix) {
      if (/^\d$/.test(sequence) && modifiedPrefix.length < 15) { modifiedPrefix += sequence; return; }
      if (sequence === '~') sequence = modifiedPrefix + sequence;
      modifiedPrefix = '';
    }
    if (sequence === '\x1b[13;5u' || sequence === '\x1b[27;5;13~') { void tui.key({ name: 'send' }); return; }
    if (tui.editing) {
      // Some terminals encode modified Backspace with CSI-u. Readline leaves its name unset.
      const backspace = /^\x1b\[(?:127|8);([56])u$/.exec(sequence);
      const deletion = backspace ? deletionKey('backspace', backspace[1] === '6')
        : key.ctrl && deletionKey(key.name ?? '', !!key.shift);
      if (deletion) { void tui.key({ name: deletion }); return; }
    }
    if (key.ctrl && (key.name === 'c' || key.name === 'd')) return stop();
    const modified = /^\x1b\[(\d+);([56])u$/.exec(sequence);
    const xterm = /^\x1b\[27;([56]);(\d+)~$/.exec(sequence);
    const code = modified ? Number(modified[1]) : xterm ? Number(xterm[2]) : undefined;
    const ctrl = code === undefined ? key.ctrl : true;
    const letter = code === undefined ? key.name : String.fromCharCode(code).toLowerCase();
    if (ctrl && letter && /^[1-9]$/.test(letter)) { void tui.key({ name: 'pane', pane: Number(letter) }); return; }
    if (ctrl && (letter === 't' || letter === 'r')) {
      void tui.key({ name: 'cycle', shift: letter === 'r' || !!key.shift || modified?.[2] === '6' || xterm?.[1] === '6' });
      return;
    }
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
