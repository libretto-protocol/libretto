/**
 * A small highlighter for the TypeScript the site shows: comments, strings, numbers, keywords, and a name that is called.
 * It reads text and writes HTML with the classes the explainer already uses (`kw`, `s`, `n`, `c`, `fn`), so the showcase's code
 * looks like the explainer's. It is not a parser, and it never runs what it reads.
 */
const KEYWORDS = new Set('import export from as const let var function return if else for of in while await async new class extends implements interface type typeof void null true false undefined throw try catch finally switch case break continue default readonly satisfies keyof static private public get set yield delete instanceof this super'.split(' '));
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`)|(\b\d[\d_]*(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)/g;

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The HTML of some TypeScript. */
export function highlight(code: string): string {
  let out = '';
  let last = 0;
  for (const match of code.matchAll(TOKEN)) {
    out += escape(code.slice(last, match.index));
    const [whole, comment, string, number, call, word] = match;
    if (comment !== undefined) out += `<span class="c">${escape(whole)}</span>`;
    else if (string !== undefined) out += `<span class="s">${escape(whole)}</span>`;
    else if (number !== undefined) out += `<span class="n">${whole}</span>`;
    else if (call !== undefined) out += KEYWORDS.has(call) ? `<span class="kw">${call}</span>` : `<span class="fn">${call}</span>`;
    else if (word !== undefined && KEYWORDS.has(word)) out += `<span class="kw">${word}</span>`;
    else out += escape(whole);
    last = (match.index as number) + whole.length;
  }
  return out + escape(code.slice(last));
}

/** Sets an element's content to some code, highlighted. */
export function show(element: HTMLElement, code: string): void {
  element.innerHTML = highlight(code);
}
