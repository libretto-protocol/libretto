import { same } from '../src/json.ts';
import type { JsonGroup } from '../src/types.ts';
import { messagesOf, type Conversation } from '../src/conversations.ts';
import type { TuiKey } from './tui.ts';

import { clean, editLine } from './edit-line.ts';
export type Tone = 'heading' | 'link' | 'label' | 'button' | 'disabled' | 'current';
export type Span = { start: number; end: number; tone: Tone };
export type Line = { spans?: Span[]; text: string; anchor?: string; selection?: { start: number; end: number }; focused?: boolean };
/** Split the measured line only after layout, so styling never changes its width. */
export function styledRuns(line: Line): { text: string; tone: Tone | 'focus' | 'current-focus' | undefined }[] {
  const runs: { text: string; tone: Tone | 'focus' | 'current-focus' | undefined }[] = [];
  Array.from(line.text).forEach((char, i) => {
    const focus = line.selection && i >= line.selection.start && i < line.selection.end;
    const base = line.spans?.find(span => i >= span.start && i < span.end)?.tone;
    const tone = focus ? (base === 'current' ? 'current-focus' : 'focus') : base;
    const last = runs[runs.length - 1];
    if (last && last.tone === tone) last.text += char;
    else runs.push({ text: char, tone });
  });
  return runs;
}
type Fragment = { id: string; column: number; text: string };

/** A draft and a reading position belong to one conversation, across watch updates and tab changes. */
export class ConversationPane {
  body: { text: string } | undefined;
  draft = '';
  cursor = 0;
  private anchor: Fragment | undefined;
  private fragments: Fragment[] = [];
  private source: JsonGroup['messages'] | undefined;
  private width = 0;
  private top = 0;
  private height = 1;
  private previous: JsonGroup[] = [];
  private unread = false;

  follow(): void { this.anchor = undefined; this.unread = false; }

  scroll(delta: number, page: boolean): void {
    const bottom = Math.max(0, this.fragments.length - this.height);
    const top = Math.min(bottom, Math.max(0, this.top + delta * (page ? this.height : 1)));
    if (top === bottom) this.follow();
    else this.anchor = this.fragments[top];
  }

  private reflow(node: JsonGroup, width: number): void {
    if (node.messages === this.source && width === this.width) return;
    this.source = node.messages;
    this.width = width;
    const fragments: Fragment[] = [];
    const messages = messagesOf(node);
    for (const [i, message] of messages.entries()) {
      const id = String(message.id ?? i);
      const speaker = message.own ? 'You' : typeof message.speaker === 'string' ? message.speaker : 'Notice';
      const suffix = message.status === 'writing' ? ' …' : message.status === 'cut' || message.status === 'failed'
        ? ' (' + message.status + (message.reason ? ': ' + message.reason : '') + ')' : '';
      const name = speaker + (message.ai ? ' [AI]' : '') + (message.only ? ' (to ' + message.only + ')' : '');
      const label = message.own ? '< ' + name : name + ' >';
      const body = (typeof message.text === 'string' ? message.text : '') + suffix;
      const paragraphs = [label, ...body.split('\n')];
      if (i) fragments.push({ id, column: -1, text: '' });
      let column = 0;
      for (const paragraph of paragraphs) {
        const chars = Array.from(clean(paragraph));
        if (!chars.length) fragments.push({ id, column, text: '' });
        for (let start = 0; start < chars.length;) {
          let end = Math.min(start + width, chars.length);
          if (end < chars.length && chars[end] !== ' ') {
            const space = chars.slice(start, end).lastIndexOf(' ');
            if (space > 0) end = start + space + 1;
          }
          const text = chars.slice(start, end).join('').trimEnd();
          const pad = message.own ? ' '.repeat(width - Array.from(text).length) : '';
          fragments.push({ id, column: column + start, text: pad + text });
          start = end;
        }
        column += chars.length + 1;
      }
    }
    if (this.anchor) {
      const before = new Map(this.previous.map(message => [message.id, message]));
      if (messages.some(message => !before.has(message.id) || !same(before.get(message.id)!, message))) this.unread = true;
    }
    this.previous = messages;
    this.fragments = fragments;
  }

  transcript(conversation: Conversation, width: number, height: number): string[] {
    this.reflow(conversation.node, width);
    const fragments = this.fragments;
    this.height = Math.max(1, height - Number(this.unread && height > 1));
    const bottom = Math.max(0, fragments.length - this.height);
    if (!this.anchor) this.top = bottom;
    else {
      const anchor = this.anchor;
      let start = -1;
      for (let i = 0; i < fragments.length; i++) {
        const row = fragments[i]!;
        if (row.id === anchor.id && row.column <= anchor.column) start = i;
      }
      this.top = Math.min(bottom, start < 0 ? this.top : start);
    }
    const out = fragments.slice(this.top, this.top + this.height).map(row => row.text);
    if (!out.length) out.push('Nothing has been said yet.');
    while (out.length < this.height) out.push('');
    if (this.unread && height > 1) out.push('↓ New messages');
    return out;
  }

  edit(key: TuiKey): void {
    const next = editLine(this.draft, this.cursor, key);
    this.draft = next.text;
    this.cursor = next.cursor;
  }

  composer(width: number, maxRows: number, focused: boolean, editing: boolean): Line[] {
    const chars = Array.from(this.draft);
    if (editing) chars.splice(this.cursor, 0, '│');
    const rows = [''];
    let cursorRow = 0, cursorCol = 0, col = 0;
    for (let i = 0; i <= chars.length; i++) {
      const char = chars[i];
      if (col === width && char !== '\n' && char !== undefined) { rows.push(''); col = 0; }
      if (i === this.cursor) { cursorRow = rows.length - 1; cursorCol = col; }
      if (char === '\n') { rows.push(''); col = 0; }
      else if (char !== undefined) { rows[rows.length - 1] += char; col++; }
    }
    const count = rows.length;
    const first = Math.max(0, Math.min(count - maxRows, cursorRow - maxRows + 1));
    const out: Line[] = [];
    for (let row = first; row < Math.min(count, first + maxRows); row++) {
      const text = rows[row]!;
      if (focused && row === cursorRow) {
        const col = Math.min(cursorCol, Math.max(0, Array.from(text).length - 1));
        out.push({ text: text || ' ', focused: true, selection: { start: col, end: col + 1 } });
      } else out.push({ text });
    }
    return out;
  }
}
