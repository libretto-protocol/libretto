import { styledRuns, type Line } from '../terminal/conversation-pane.ts';
import { ansiStyle, tones } from '../terminal/ansi.ts';
import { deletionKey } from '../terminal/edit-line.ts';
import type { Protocol } from '../src/scenes.ts';
import { Session, Tui } from '../terminal/index.ts';
import type { CliPresenter, SessionApp, TuiKey, TuiPresenter } from '../terminal/index.ts';

/** Which terminal, and the presenter that draws it: `tuiPresenter` for the keyboard, `cliPresenter` for commands. */
type Options = { address: string; refreshInterval?: number }
  & ({ mode: 'tui'; presenter: TuiPresenter } | { mode: 'cli'; presenter: CliPresenter });
type Preview = { open(): Promise<void>; close(): void; readonly running: boolean };

function keyboard<Context>(element: HTMLElement, app: SessionApp<Context>, context: Context, address: string, presenter: TuiPresenter): Preview {
  const screen = document.createElement('pre');
  screen.className = 'screen';
  screen.tabIndex = 0;
  screen.setAttribute('role', 'application');
  screen.setAttribute('aria-label', 'Interactive terminal. Use Tab or arrows to navigate, Enter to act, and uppercase H for help.');
  element.append(screen);

  const paint = (line: Line) => {
    const fragment = document.createDocumentFragment();
    for (const { text, tone } of styledRuns(line)) {
      if (!tone) { fragment.append(text); continue; }
      const span = document.createElement(tone === 'focus' ? 'mark' : 'span');
      span.className = 'tui-' + tone;
      span.textContent = text;
      fragment.append(span);
    }
    return fragment;
  };
  const draw = () => {
    if (!tui.running) {
      screen.textContent = 'Session closed.';
      return;
    }
    const style = getComputedStyle(screen);
    const width = screen.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = screen.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const lines = tui.frame(Math.max(4, Math.floor(height / parseFloat(style.lineHeight))),
      Math.max(12, Math.floor(width / (parseFloat(style.fontSize) * 0.61))), undefined, paint);
    screen.replaceChildren(...lines.flatMap((line, index) => index ? ['\n', line] : [line]));
  };
  const tui = new Tui(app, context, draw, presenter);
  const resize = new ResizeObserver(draw);
  resize.observe(screen);
  const names: Record<string, string> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  screen.onblur = () => tui.blur();
  screen.onkeydown = event => {
    if (!tui.running || event.altKey || event.metaKey || event.isComposing) return;
    if (event.ctrlKey) {
      if (/^[1-9]$/.test(event.key)) {
        event.preventDefault();
        void tui.key({ name: 'pane', pane: Number(event.key) });
        return;
      }
      const command = (tui.editing && deletionKey(event.key.toLowerCase(), event.shiftKey)) || { enter: 'send', t: 'cycle', r: 'cycle', j: 'scrolldown', k: 'scrollup' }[event.key.toLowerCase()];
      if (command) { event.preventDefault(); void tui.key({ name: command, shift: event.shiftKey || event.key.toLowerCase() === 'r' }); }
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

function commands<Context>(element: HTMLElement, app: SessionApp<Context>, context: Context, address: string, presenter: CliPresenter): Preview {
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
  const classes = new Map(Object.entries(tones).map(([name, code]) => [String(code), 'cli-' + name]));
  function say(text: string, kind = 'out'): void {
    const line = document.createElement('div');
    line.className = kind;
    if (kind === 'out') {
      let tone: string | undefined;
      let offset = 0;
      const append = (chunk: string) => {
        if (!tone) { line.append(chunk); return; }
        const span = document.createElement('span');
        span.className = tone;
        span.textContent = chunk;
        line.append(span);
      };
      for (const match of text.matchAll(/\x1b\[(\d+)m/g)) {
        append(text.slice(offset, match.index));
        tone = classes.get(match[1]!);
        offset = match.index! + match[0].length;
      }
      append(text.slice(offset));
    } else line.textContent = text;
    const atBottom = screen.scrollHeight - screen.scrollTop - screen.clientHeight <= 1;
    screen.append(line);
    if (atBottom) screen.scrollTop = screen.scrollHeight;
  }
  let answer: ((accepted: boolean) => void) | undefined;
  let handling = false;
  const session = new Session(app, context, address, {
    style: ansiStyle, prompt: value => { prompt.data = value; }, say, confirm: question => new Promise(resolve => { say(question, 'ask'); answer = resolve; }),
  }, { presenter });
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
export async function mountTerminal<Context>(element: HTMLElement, app: Pick<Protocol<Context>, 'act' | 'read' | 'watch' | 'changed'>,
  context: Context, options: Options): Promise<{ close(): void }> {
  const { address, refreshInterval } = options;
  if (options?.presenter === undefined) throw new Error('Give a presenter, such as tuiPresenter or cliPresenter.');
  element.replaceChildren();
  element.classList.add('libretto-terminal');
  const preview = options.mode === 'tui' ? keyboard(element, app, context, address, options.presenter)
    : commands(element, app, context, address, options.presenter);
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
