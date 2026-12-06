import type { Protocol } from '../src/scenes.ts';
import { Session, Tui } from '../terminal/index.ts';
import type { SessionApp, TuiKey } from '../terminal/index.ts';

type Options = { address: string; mode: 'cli' | 'tui'; refreshInterval?: number };
type Preview = { open(): Promise<void>; close(): void; readonly running: boolean };

function keyboard<Context>(element: HTMLElement, app: SessionApp<Context>, context: Context, address: string): Preview {
  const screen = document.createElement('pre');
  screen.className = 'screen';
  screen.tabIndex = 0;
  screen.setAttribute('role', 'application');
  screen.setAttribute('aria-label', 'Interactive terminal. Use Tab or arrows to navigate, Enter to act, and uppercase H for help.');
  const help = document.createElement('div');
  help.className = 'line';
  element.append(screen, help);

  const highlight = (before: string, selected: string, after: string) => {
    const mark = document.createElement('mark');
    mark.textContent = selected;
    const line = document.createDocumentFragment();
    line.append(before, mark, after);
    return line;
  };
  const draw = () => {
    if (!tui.running) {
      screen.textContent = 'Session closed.';
      help.textContent = '';
      return;
    }
    const style = getComputedStyle(screen);
    const width = screen.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = screen.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    // Help occupies its own grid row outside the measured screen.
    const lines = tui.frame(Math.max(4, 1 + Math.floor(height / parseFloat(style.lineHeight))),
      Math.max(12, Math.floor(width / (parseFloat(style.fontSize) * 0.61))), highlight);
    help.replaceChildren(lines.pop() ?? '');
    screen.replaceChildren(...lines.flatMap((line, index) => index ? ['\n', line] : [line]));
  };
  const tui = new Tui(app, context, draw);
  const resize = new ResizeObserver(draw);
  resize.observe(screen);
  const names: Record<string, string> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  screen.onblur = () => tui.blur();
  screen.onkeydown = event => {
    if (!tui.running || event.altKey || event.metaKey || event.isComposing) return;
    if (event.ctrlKey) {
      const command = { t: 'cycle', j: 'scrolldown', k: 'scrollup' }[event.key.toLowerCase()];
      if (command) { event.preventDefault(); void tui.key({ name: command, shift: event.shiftKey }); }
      return;
    }
    if (event.key === 'Tab' && !tui.canTab(event.shiftKey)) return;
    const key: TuiKey = { name: names[event.key] ?? event.key.toLowerCase(), shift: event.shiftKey };
    if (Array.from(event.key).length === 1) key.text = event.key;
    event.preventDefault();
    void tui.key(key);
  };
  return {
    open: () => tui.open(address),
    close() { resize.disconnect(); screen.onkeydown = null; screen.onblur = null; tui.close(); },
    get running() { return tui.running; },
  };
}

function commands<Context>(element: HTMLElement, app: SessionApp<Context>, context: Context, address: string): Preview {
  const screen = document.createElement('div');
  screen.className = 'screen';
  screen.setAttribute('role', 'log');
  const form = document.createElement('form');
  form.className = 'line';
  const input = document.createElement('input');
  input.className = 'typed';
  input.setAttribute('aria-label', 'Terminal command');
  input.autocomplete = 'off';
  input.spellcheck = false;
  const prompt = document.createTextNode('> ');
  form.append(prompt, input);
  element.append(screen, form);
  function say(text: string, kind = 'out'): void {
    const line = document.createElement('div');
    line.className = kind;
    line.textContent = text;
    const atBottom = screen.scrollHeight - screen.scrollTop - screen.clientHeight <= 1;
    screen.append(line);
    if (atBottom) screen.scrollTop = screen.scrollHeight;
  }
  let answer: ((accepted: boolean) => void) | undefined;
  let handling = false;
  const session = new Session(app, context, address, {
    prompt: value => { prompt.data = value; }, say, confirm: question => new Promise(resolve => { say(question, 'ask'); answer = resolve; }),
  });
  form.onsubmit = async event => {
    event.preventDefault();
    const text = input.value;
    if (handling && !answer) return;
    input.value = '';
    say(session.prompt + text, 'typed-line');
    if (answer) {
      answer(/^y(es)?$/i.test(text.trim()));
      answer = undefined;
      return;
    }
    handling = true;
    try { await session.handle(text); }
    catch (error) { say(String(error)); }
    finally { handling = false; }
    if (!session.running) { say('Session closed.'); input.disabled = true; }
  };
  return {
    open: () => session.start(),
    close() { answer?.(false); session.close(); form.onsubmit = null; },
    get running() { return session.running; },
  };
}

/** Attach the same terminal presenter as the command to a page. The caller owns the app. */
export async function mountTerminal<Context>(element: HTMLElement, app: Pick<Protocol<Context>, 'act' | 'watch' | 'changed'>,
  context: Context, { address, mode, refreshInterval }: Options): Promise<{ close(): void }> {
  element.replaceChildren();
  element.classList.add('libretto-terminal');
  const preview = (mode === 'tui' ? keyboard : commands)(element, app, context, address);
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.hidden = true;
  element.append(status);
  let timer: number | undefined;
  async function refresh(): Promise<void> {
    if (!preview.running) return;
    try {
      if (!document.hidden) await app.changed();
      status.hidden = true;
    } catch (error) {
      status.textContent = String(error);
      status.hidden = false;
    }
    if (preview.running) timer = window.setTimeout(refresh, refreshInterval);
  }
  function close(): void {
    window.clearTimeout(timer);
    preview.close();
    element.replaceChildren();
  }
  try {
    await preview.open();
    if (refreshInterval && refreshInterval > 0) timer = window.setTimeout(refresh, refreshInterval);
    return { close };
  } catch (error) { close(); throw error; }
}
