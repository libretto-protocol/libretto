import { same } from '../src/json.ts';
import type { JsonGroup } from '../src/types.ts';
import { linesOf, type Talk } from '../src/talks.ts';
import type { TuiKey } from './tui.ts';

export const clean = (text: string): string => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
export type Line = { text: string; anchor?: string; selection?: { start: number; end: number }; focused?: boolean };
type Fragment = { id: string; column: number; text: string };

/** A draft and a reading position belong to one talk, across watch updates and tab changes. */
export class TalkPane {
  draft = '';
  cursor = 0;
  private anchor: Fragment | undefined;
  private fragments: Fragment[] = [];
  private source: JsonGroup['lines'] | undefined;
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
    if (node.lines === this.source && width === this.width) return;
    this.source = node.lines;
    this.width = width;
    const fragments: Fragment[] = [];
    const lines = linesOf(node);
    for (const [i, line] of lines.entries()) {
      const id = String(line.id ?? i);
      const speaker = line.own ? 'You' : typeof line.speaker === 'string' ? line.speaker : 'Notice';
      const suffix = line.status === 'writing' ? ' …' : line.status === 'cut' || line.status === 'failed'
        ? ' (' + line.status + (line.reason ? ': ' + line.reason : '') + ')' : '';
      const label = speaker + (line.ai ? ' [AI]' : '') + (line.only ? ' (to ' + line.only + ')' : '') + '> ';
      const paragraphs = (label + (typeof line.text === 'string' ? line.text : '') + suffix).split('\n');
      let column = 0;
      for (const paragraph of paragraphs) {
        const chars = Array.from(clean(paragraph));
        for (let start = 0; start < Math.max(1, chars.length); start += width) {
          fragments.push({ id, column: column + start, text: chars.slice(start, start + width).join('') });
        }
        column += chars.length + 1;
      }
    }
    if (this.anchor) {
      const before = new Map(this.previous.map(line => [line.id, line]));
      if (lines.some(line => !before.has(line.id) || !same(before.get(line.id)!, line))) this.unread = true;
    }
    this.previous = lines;
    this.fragments = fragments;
  }

  transcript(talk: Talk, width: number, height: number): string[] {
    this.reflow(talk.node, width);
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
    const chars = Array.from(this.draft);
    switch (key.name) {
      case 'left': this.cursor = Math.max(0, this.cursor - 1); break;
      case 'right': this.cursor = Math.min(chars.length, this.cursor + 1); break;
      case 'home': this.cursor = 0; break;
      case 'end': this.cursor = chars.length; break;
      case 'backspace': if (this.cursor) chars.splice(--this.cursor, 1); break;
      case 'delete': chars.splice(this.cursor, 1); break;
      default:
        if (key.text) {
          const typed = Array.from(clean(key.text));
          chars.splice(this.cursor, 0, ...typed);
          this.cursor += typed.length;
        }
    }
    this.draft = chars.join('');
  }

  composer(width: number, focused: boolean, editing: boolean): Line {
    const chars = Array.from(this.draft);
    const prefix = width >= 16 ? 'Message  ' : '> ';
    if (editing) chars.splice(this.cursor, 0, '│');
    const space = Math.max(1, width - prefix.length - 2);
    const from = Math.max(0, this.cursor - space + 1);
    const text = (prefix + '[' + chars.slice(from, from + space).join('') + ']').slice(0, width);
    return focused ? { text, focused, selection: { start: 0, end: Array.from(text).length } } : { text };
  }
}
