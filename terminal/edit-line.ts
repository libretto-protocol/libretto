import type { TuiKey } from './tui.ts';

export const clean = (text: string): string => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');

export function deletionKey(name: string, shift: boolean): string | undefined {
  if (name === 'w') return 'delete-word';
  if (name === 'u') return 'delete-to-start';
  if (name === 'backspace') return shift ? 'clear-line' : 'delete-word';
  return undefined;
}

export function editLine(text: string, cursor: number, key: TuiKey, replace = false): { text: string; cursor: number } {
  const chars = Array.from(text);
  switch (key.name) {
    case 'newline': chars.splice(cursor++, 0, '\n'); break;
    case 'left': cursor = Math.max(0, cursor - 1); break;
    case 'right': cursor = Math.min(chars.length, cursor + 1); break;
    case 'home': cursor = 0; break;
    case 'end': cursor = chars.length; break;
    case 'backspace': if (cursor) chars.splice(--cursor, 1); break;
    case 'delete-word': {
      const end = cursor;
      while (cursor && /\s/u.test(chars[cursor - 1]!)) cursor--;
      while (cursor && !/\s/u.test(chars[cursor - 1]!)) cursor--;
      chars.splice(cursor, end - cursor);
      break;
    }
    case 'delete-to-start': chars.splice(0, cursor); cursor = 0; break;
    case 'clear-line': return { text: '', cursor: 0 };
    case 'delete': chars.splice(cursor, 1); break;
    default:
      if (key.text) {
        if (replace) { chars.length = 0; cursor = 0; }
        const typed = Array.from(clean(key.text));
        chars.splice(cursor, 0, ...typed);
        cursor += typed.length;
      }
  }
  return { text: chars.join(''), cursor };
}
