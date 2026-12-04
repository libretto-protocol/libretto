/**
 * The specification and the documents beside it, drawn from their Markdown as it is written: `spec.html` shows
 * `spec.md`, and `spec.html?doc=bindings/http.md` a binding. A link from one of them to another stays on this page.
 */
import { render } from './markdown.ts';

/** The documents this page shows, by their place in the repository, in the order the list beside them gives. */
const DOCUMENTS: ReadonlyArray<readonly [string, string]> = [
  ['spec.md', 'The specification'],
  ['bindings/http.md', 'Over HTTP'],
  ['bindings/mcp.md', 'Over the Model Context Protocol'],
  ['bindings/webmcp.md', 'Over WebMCP'],
  ['prior-art.md', 'Earlier and nearer work'],
  ['open-questions.md', 'Decisions and open questions'],
  ['findings.md', 'Findings from the library'],
];
const SHOWN = new Set(DOCUMENTS.map(([path]) => path));

const asked = new URLSearchParams(location.search).get('doc') ?? 'spec.md';
const doc = SHOWN.has(asked) ? asked : 'spec.md';
const folder = doc.includes('/') ? doc.slice(0, doc.lastIndexOf('/') + 1) : '';

/** Where a link in the document leads: another of these documents on this page, anything else of the repository as a file. */
function link(target: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return target;
  const resolved = new URL(target, `https://repository/${folder}`);
  const path = resolved.pathname.slice(1);
  return SHOWN.has(path) ? `spec.html?doc=${path}${resolved.hash}` : `../${path}${resolved.hash}`;
}

// The review has a link of its own in the site's header, which is then the current one, and Spec is not.
if (doc === 'prior-art.md') {
  document.querySelector('.site-bar nav a[href="spec.html"]')?.removeAttribute('aria-current');
  document.querySelector('.site-bar nav a[href="spec.html?doc=prior-art.md"]')?.setAttribute('aria-current', 'page');
}

const text = document.getElementById('text') as HTMLElement;
const toc = document.getElementById('toc') as HTMLElement;
(document.getElementById('docs') as HTMLElement).innerHTML = DOCUMENTS
  .map(([path, name]) => `<a href="spec.html${path === 'spec.md' ? '' : `?doc=${path}`}"${path === doc ? ' aria-current="page"' : ''}>${name}</a>`)
  .join('');

void fetch(`../${doc}`, { cache: 'no-cache' }).then(response => {
  if (!response.ok) throw new Error(`${doc} could not be read.`);
  return response.text();
}).then(markdown => {
  const { html, title, headings } = render(markdown, link);
  document.title = title.startsWith('Libretto') ? title : `Libretto: ${title}`;
  // A document with a table too wide for the column of text is given the width of the page.
  document.body.classList.toggle('wide', /<tr><th>(?:[^<]|<(?!\/tr>))*(?:<th>(?:[^<]|<(?!\/tr>))*){7}/.test(html));
  text.innerHTML = `${html}<p class="note source">Drawn from <a href="../${doc}">${doc}</a>, as it is written in the repository.</p>`;
  toc.innerHTML = headings
    .filter(heading => heading.level <= 3)
    .map(heading => `<a class="level-${heading.level}" href="#${heading.id}">${heading.text.replace(/<a [^>]*>|<\/a>/g, '')}</a>`)
    .join('');
  // The address may name a heading, which is there only now.
  if (location.hash !== '') document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
}).catch((error: unknown) => {
  text.innerHTML = `<p class="note">${error instanceof Error ? error.message : 'The document could not be read.'}</p>`;
});
