/**
 * The Markdown the project's documents are written in, as HTML: headings with ids, paragraphs, lists (one level
 * nested), tables, fenced code, and inline code, bold, emphasis and links. It is not a general Markdown parser; it
 * reads what these documents use, so that the site shows them as they are written, with nothing copied by hand.
 */
import { highlight } from './highlight.ts';

export type Heading = { readonly level: number; readonly id: string; readonly text: string };
export type Rendered = { readonly html: string; readonly title: string; readonly headings: readonly Heading[] };

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An id for a heading, as GitHub makes one: lower case, spaces as hyphens, other punctuation left out. */
export const slug = (text: string): string => text.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');

/** JSON coloured as the explainer colours it: keys, strings, numbers, and the mark `"$": "…"`. */
function json(code: string): string {
  return escape(code).replace(/(&quot;\$&quot;: &quot;[^&]*&quot;)|(&quot;(?:[^&\\]|\\.|&(?!quot;))*&quot;)(\s*:)?|(-?\b\d+(?:\.\d+)?\b)|\b(true|false|null)\b/g,
    (whole, mark: string | undefined, string: string | undefined, colon: string | undefined, number: string | undefined, word: string | undefined) => {
      if (mark !== undefined) return `<span class="m">${mark}</span>`;
      if (string !== undefined) return colon !== undefined ? `<span class="k">${string}</span>${colon}` : `<span class="s">${string}</span>`;
      if (number !== undefined) return `<span class="n">${number}</span>`;
      if (word !== undefined) return `<span class="kw">${word}</span>`;
      return whole;
    });
}

/** Inline Markdown in one run of text. `link` says where a link's target leads in the site. */
function inline(text: string, link: (target: string) => string): string {
  // Code first, so that nothing inside it is read as Markdown.
  const codes: string[] = [];
  let out = text.replace(/`([^`]+)`/g, (_whole, code: string) => `\u0000${codes.push(`<code>${escape(code)}</code>`) - 1}\u0000`);
  out = escape(out);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_whole, words: string, target: string) => `<a href="${escape(link(target.replace(/&amp;/g, '&')))}">${words}</a>`);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?![\w*])/g, '$1<em>$2</em>');
  return out.replace(/\u0000(\d+)\u0000/g, (_whole, index: string) => codes[Number(index)] as string);
}

const cells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());

/** A document's HTML, its title (its first heading), and its headings for a table of contents. */
export function render(markdown: string, link: (target: string) => string = target => target): Rendered {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const html: string[] = [];
  const headings: Heading[] = [];
  const used = new Map<string, number>();
  let title = '';
  let index = 0;
  const at = (offset = 0): string | undefined => lines[index + offset];

  /** A list from the current line, its items `- ` or `1. ` at this indent, deeper lines a list inside an item. */
  const list = (indent: number): string => {
    const ordered = /^\s*\d+\.\s/.test(at() ?? '');
    const items: string[] = [];
    while (index < lines.length) {
      const line = at() as string;
      const item = /^(\s*)(?:-|\d+\.)\s+(.*)$/.exec(line);
      if (item === null || (item[1] as string).length !== indent) break;
      let words = item[2] as string;
      index++;
      let inner = '';
      // Lines that carry on the item, and a list one level in.
      while (index < lines.length) {
        const next = at() as string;
        const deeper = /^(\s+)(?:-|\d+\.)\s/.exec(next);
        if (deeper !== null && (deeper[1] as string).length > indent) { inner += list((deeper[1] as string).length); continue; }
        if (next.trim() === '' || /^\s*(?:-|\d+\.)\s/.test(next) || /^(#|```|\|)/.test(next)) break;
        words += ` ${next.trim()}`;
        index++;
      }
      items.push(`<li>${inline(words, link)}${inner}</li>`);
    }
    return ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`;
  };

  while (index < lines.length) {
    const line = at() as string;
    if (line.trim() === '') { index++; continue; }

    const fence = /^```(\w*)\s*$/.exec(line);
    if (fence !== null) {
      const body: string[] = [];
      index++;
      while (index < lines.length && !/^```\s*$/.test(at() as string)) body.push(lines[index++] as string);
      index++;
      const code = body.join('\n');
      const language = fence[1] ?? '';
      const coloured = language === 'json' ? json(code) : language === 'ts' || language === 'typescript' || language === 'js' ? highlight(code) : escape(code);
      html.push(`<div class="block">${language === '' ? '' : `<div class="label"><span></span><span>${escape(language)}</span></div>`}<pre>${coloured}</pre></div>`);
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading !== null) {
      const level = (heading[1] as string).length;
      const words = heading[2] as string;
      const base = slug(words);
      const seen = used.get(base) ?? 0;
      used.set(base, seen + 1);
      const id = seen === 0 ? base : `${base}-${seen}`;
      if (level === 1 && title === '') title = words.replace(/`/g, '');
      else headings.push({ level, id, text: inline(words, link) });
      html.push(`<h${level} id="${id}">${inline(words, link)}</h${level}>`);
      index++;
      continue;
    }

    if (line.startsWith('|') && /^\|?\s*:?-{3,}/.test(at(1) ?? '')) {
      const head = cells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && (at() as string).startsWith('|')) rows.push(cells(lines[index++] as string));
      const empty = head.every(cell => cell === '');
      html.push(`<div class="table"><table>${empty ? '' : `<thead><tr>${head.map(cell => `<th>${inline(cell, link)}</th>`).join('')}</tr></thead>`}<tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${inline(cell, link)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }

    if (/^(?:-|\d+\.)\s/.test(line)) {
      html.push(list(0));
      continue;
    }

    const words: string[] = [];
    while (index < lines.length) {
      const next = at() as string;
      if (next.trim() === '' || /^(#|```|\||-\s|\d+\.\s)/.test(next)) break;
      words.push(next.trim());
      index++;
    }
    html.push(`<p>${inline(words.join(' '), link)}</p>`);
  }
  return { html: html.join('\n'), title, headings };
}
