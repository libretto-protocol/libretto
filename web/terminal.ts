/**
 * The terminal face drawn in a browser page: the same session as a real terminal's (src/session.ts), its screen a
 * block of text and its keyboard one line to type in. For a page that shows the terminal door without a terminal.
 */
import { Session } from '../src/session.ts';
import type { Seated } from '../src/types.ts';
import { h } from './face.ts';

/** Mounts a terminal into an element, reading a scene through a server's three functions. */
export function mountTerminal(root: HTMLElement, seated: Seated, address: string): Session {
  root.classList.add('libretto-terminal');
  const screen = h('pre', { class: 'screen', 'aria-live': 'polite' });
  const prompt = h('span', { class: 'prompt' }, '>');
  const field = h('input', { class: 'typed', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Type a command' }) as HTMLInputElement;
  const form = h('form', { class: 'line' }, prompt, field);
  root.replaceChildren(screen, form);

  const print = (text: string, kind = ''): void => {
    const block = h('div', { class: `out ${kind}`.trim() }, text);
    screen.append(block);
    screen.scrollTop = screen.scrollHeight;
  };
  let pending: ((yes: boolean) => void) | undefined;

  const session = new Session(seated, address, {
    say: text => print(text),
    confirm: question => {
      print(question, 'ask');
      return new Promise(resolve => { pending = resolve; });
    },
    pause: milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
    prompt: inTalk => { prompt.textContent = inTalk ? 'You>' : '>'; },
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const line = field.value;
    field.value = '';
    print(`${prompt.textContent ?? '>'} ${line}`, 'typed-line');
    if (pending !== undefined) {
      const answer = pending;
      pending = undefined;
      answer(/^y(es)?$/i.test(line.trim()));
      return;
    }
    void session.handle(line, true);
  });
  root.addEventListener('click', () => { if (window.getSelection()?.toString() === '') field.focus(); });
  void session.start();
  return session;
}
