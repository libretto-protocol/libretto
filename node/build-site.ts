/**
 * Builds the static website and interactive showcase into `docs/` for GitHub Pages (or any static file server, at root
 * or under a project subpath). Every showcase door runs in the browser against the real example apps in memory.
 */
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, type Plugin } from 'esbuild';
import { libretto, rest, type Scene } from './index.ts';
import { typesOf } from './generator.ts';
import { mcpPage } from './mcp-page.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SITE = join(ROOT, 'site');
const DOCS = join(ROOT, 'docs');
const ASSETS = join(DOCS, 'assets');
const REPO = join(DOCS, 'repo');

const APPS = [
  { name: 'counter', folder: 'counter', title: 'Counter' },
  { name: 'order', folder: 'shop', title: 'Simple Shop' },
  { name: 'mail', folder: 'mail', title: 'Email Client' },
] as const;

const SWAGGER = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';

async function copyFileTo(src: string, dst: string): Promise<void> {
  await mkdir(dirname(dst), { recursive: true });
  await cp(src, dst);
}

/** Virtual entry points for esbuild so no temporary files are written into `site/`. */
function virtualEntries(entries: Readonly<Record<string, { contents: string; loader: 'ts' | 'jsx' }>>): Plugin {
  const namespace = 'libretto-site-virtual';
  return {
    name: namespace,
    setup(buildApi) {
      buildApi.onResolve({ filter: /^virtual:/ }, args => ({ path: args.path.slice('virtual:'.length), namespace }));
      buildApi.onLoad({ filter: /.*/, namespace }, args => {
        const entry = entries[args.path];
        if (!entry) return undefined;
        return { contents: entry.contents, loader: entry.loader, resolveDir: SITE };
      });
    },
  };
}

async function main(): Promise<void> {
  await rm(DOCS, { recursive: true, force: true });
  await mkdir(ASSETS, { recursive: true });
  await writeFile(join(DOCS, '.nojekyll'), '');

  // Copy stylesheets, theme script, and site icons used directly by pages and preview frames.
  for (const asset of ['bar.css', 'explainer.css', 'site.css', 'spec.css', 'theme.js', 'icon.svg', 'icon.png']) {
    await copyFileTo(join(SITE, asset), join(DOCS, asset));
  }
  await copyFileTo(join(ROOT, 'web', 'libretto.css'), join(ASSETS, 'libretto.css'));
  await copyFileTo(join(ROOT, 'web', 'terminal.css'), join(ASSETS, 'terminal.css'));

  // Copy Markdown specs and example source files into docs/repo/ so relative fetches work on GitHub Pages.
  for (const md of ['spec.md', 'decisions.md']) {
    await copyFileTo(join(ROOT, md), join(REPO, md));
  }
  for (const name of await readdir(join(ROOT, 'bindings'))) {
    if (name.endsWith('.md')) await copyFileTo(join(ROOT, 'bindings', name), join(REPO, 'bindings', name));
  }
  await copyFileTo(join(ROOT, 'examples', 'server.js'), join(REPO, 'examples', 'server.js'));
  for (const name of await readdir(join(ROOT, 'examples', 'clients'))) {
    if (/\.(js|jsx|ts)$/.test(name)) {
      await copyFileTo(join(ROOT, 'examples', 'clients', name), join(REPO, 'examples', 'clients', name));
    }
  }
  for (const { folder } of APPS) {
    for (const file of ['app.ts', 'presenter.jsx', 'presenter.css']) {
      await copyFileTo(join(ROOT, 'examples', folder, file), join(REPO, 'examples', folder, file));
    }
  }

  // Extract TypeScript input/context schemas and OpenAPI documents for each example app at build time.
  const appTypes: Record<string, ReturnType<typeof typesOf>> = {};
  for (const { name, folder, title } of APPS) {
    const appFile = join(ROOT, 'examples', folder, 'app.ts');
    const types = typesOf(appFile);
    appTypes[name] = types;
    const { default: scenes } = await import(pathToFileURL(appFile).href) as { default: Scene<unknown>[] };
    const app = await libretto(scenes, { types });
    const resources = app.handler(rest({ swagger: true, info: { title } }));
    const openapi = await resources.document();
    await writeFile(join(ASSETS, `openapi-${name}.json`), JSON.stringify(openapi, null, 2) + '\n');
    await app.close();
  }

  // Pre-bundle the self-contained MCP App HTML page and the sandboxed program REPL page.
  const mcpAppHtml = await mcpPage(join(ROOT, 'examples', 'clients', 'mcp-app.js'));
  const replBuilt = await build({
    entryPoints: [join(SITE, 'program-repl.ts')],
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    minify: true,
    write: false,
  });
  const replSource = JSON.stringify(replBuilt.outputFiles[0]!.text).replace(/</g, '\\u003c');
  await writeFile(join(DOCS, 'program-repl.html'), `<!doctype html>
<title>Libretto program shell</title>
<script>
addEventListener('message', event => {
  if (event.source !== parent || event.ports.length !== 1) return;
  const url = URL.createObjectURL(new Blob([${replSource}], {type: 'text/javascript'}));
  const worker = new Worker(url);
  URL.revokeObjectURL(url);
  worker.postMessage(event.data, event.ports);
}, {once: true});
</script>
`);

  // Virtual module that boots the in-browser showcase runtime with all three apps and their generated types.
  const bootModule = `
import counterScenes from '../examples/counter/app.ts';
import shopScenes from '../examples/shop/app.ts';
import mailScenes from '../examples/mail/app.ts';
import { createBrowserShowcase } from './browser-showcase.ts';
import { installShowcaseHost, showcaseHost } from './runtime.ts';

const APPS = [
  { name: 'counter', title: 'Counter', scenes: counterScenes, types: ${JSON.stringify(appTypes.counter)} },
  { name: 'order', title: 'Simple Shop', scenes: shopScenes, types: ${JSON.stringify(appTypes.order)} },
  { name: 'mail', title: 'Email Client', scenes: mailScenes, types: ${JSON.stringify(appTypes.mail)} },
];
const MCP_APP_HTML = ${JSON.stringify(mcpAppHtml)};

export function ensureShowcase() {
  let host = showcaseHost();
  if (!host) {
    host = createBrowserShowcase(APPS, MCP_APP_HTML);
    installShowcaseHost(host);
  }
  return host;
}
`;

  const entries: Record<string, { contents: string; loader: 'ts' | 'jsx' }> = {
    'boot.ts': { contents: bootModule, loader: 'ts' },
    'init-showcase.ts': {
      contents: `import { ensureShowcase } from 'virtual:boot.ts';\nensureShowcase();\n`,
      loader: 'ts',
    },
    'init-repo.ts': {
      contents: `window.__librettoRepo = './repo/';\n`,
      loader: 'ts',
    },
    'showcase.ts': {
      contents: `import 'virtual:init-showcase.ts';\nimport './showcase.ts';\n`,
      loader: 'ts',
    },
    'spec.ts': {
      contents: `import 'virtual:init-repo.ts';\nimport './spec.ts';\n`,
      loader: 'ts',
    },
    'highlight.ts': {
      contents: `export { show } from './highlight.ts';\n`,
      loader: 'ts',
    },
    'presenter-page.ts': {
      contents: `import 'virtual:init-showcase.ts';
const back = document.querySelector('button');
const first = location.hash;
function locationChanged() {
  document.querySelector('#address').textContent = location.hash.slice(1) || '/';
  back.disabled = location.hash === first;
}
back.onclick = () => history.back();
window.addEventListener('hashchange', locationChanged);
locationChanged();
const status = document.querySelector('#error');
try {
  const { app } = await import('./presenter-client.js');
  async function refresh() {
    try {
      if (!document.hidden) await app.changed();
      status.hidden = true;
    } catch (error) {
      status.textContent = error.message;
      status.hidden = false;
    } finally {
      window.setTimeout(refresh, 1000);
    }
  }
  window.setTimeout(refresh, 1000);
} catch (error) {
  status.textContent = error.message;
  status.hidden = false;
}
`,
      loader: 'ts',
    },
    'html-preview.ts': {
      contents: `import 'virtual:init-showcase.ts';\nimport './html-preview.ts';\n`,
      loader: 'ts',
    },
    'terminal-client.ts': {
      contents: `import 'virtual:init-showcase.ts';
try {
  await import('./terminal-client.js');
} catch (error) {
  document.querySelector('main').textContent = error instanceof Error ? error.message : String(error);
}
`,
      loader: 'ts',
    },
    'webmcp-preview.ts': {
      contents: `import 'virtual:init-showcase.ts';\nimport './webmcp-preview.ts';\n`,
      loader: 'ts',
    },
    'swagger.ts': {
      contents: `import { ensureShowcase } from 'virtual:boot.ts';
const requested = new URLSearchParams(location.search).get('app');
const name = requested === 'order' || requested === 'mail' ? requested : 'counter';
const host = ensureShowcase();
const restPrefix = location.origin + '/showcase/' + name + '/rest';
const nativeFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const resolved = new URL(url, location.href).href;
  if (resolved === restPrefix || resolved.startsWith(restPrefix + '/')) return host.fetch(resolved, init);
  return nativeFetch(input, init);
};
try {
  const response = await nativeFetch('assets/openapi-' + name + '.json');
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const spec = await response.json();
  spec.servers = [{ url: restPrefix }];
  window.SwaggerUIBundle({
    spec,
    validatorUrl: null,
    dom_id: '#swagger',
    tryItOutEnabled: true,
    displayRequestDuration: true,
    defaultModelsExpandDepth: 0,
  });
} catch (error) {
  document.getElementById('swagger').textContent = 'Could not open the API document. ' + (error instanceof Error ? error.message : String(error));
}
`,
      loader: 'ts',
    },
  };

  for (const { name, folder } of APPS) {
    entries[`custom-${name}.jsx`] = {
      contents: `import { createRoot } from 'react-dom/client';
import Presenter from '../examples/${folder}/presenter.jsx';
import { ensureShowcase } from 'virtual:boot.ts';
const host = ensureShowcase();
const app = await host.connect(${JSON.stringify(name)}, 'custom-presenter');
createRoot(document.querySelector('main')).render(<Presenter app={app.toObjects()} />);
`,
      loader: 'jsx',
    };
  }

  await build({
    entryPoints: {
      showcase: 'virtual:showcase.ts',
      spec: 'virtual:spec.ts',
      highlight: 'virtual:highlight.ts',
      'presenter-page': 'virtual:presenter-page.ts',
      'html-preview': 'virtual:html-preview.ts',
      'terminal-client': 'virtual:terminal-client.ts',
      'webmcp-preview': 'virtual:webmcp-preview.ts',
      swagger: 'virtual:swagger.ts',
      'custom-counter': 'virtual:custom-counter.jsx',
      'custom-order': 'virtual:custom-order.jsx',
      'custom-mail': 'virtual:custom-mail.jsx',
    },
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    minify: true,
    outdir: ASSETS,
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [virtualEntries(entries)],
  });

  // Write top-level pages with script paths rewritten to the compiled assets.
  await copyFileTo(join(SITE, 'index.html'), join(DOCS, 'index.html'));

  const libraryHtml = (await readFile(join(SITE, 'library.html'), 'utf8'))
    .replace("from './highlight.ts'", "from './assets/highlight.js'");
  await writeFile(join(DOCS, 'library.html'), libraryHtml);

  const specHtml = (await readFile(join(SITE, 'spec.html'), 'utf8'))
    .replace('src="spec.ts"', 'src="assets/spec.js"');
  await writeFile(join(DOCS, 'spec.html'), specHtml);

  const showcaseHtml = (await readFile(join(SITE, 'showcase.html'), 'utf8'))
    .replace('src="showcase.ts"', 'src="assets/showcase.js"');
  await writeFile(join(DOCS, 'showcase.html'), showcaseHtml);

  // Write static preview frame pages using relative asset paths (safe under root or subpath).
  await writeFile(join(DOCS, 'presenter.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto presenter</title>
<script src="theme.js"></script>
<link rel="stylesheet" href="site.css">
<link rel="stylesheet" href="assets/libretto.css">
</head>
<body class="preview">
<header class="scene-bar"><button type="button" aria-label="Back">←</button><code id="address"></code></header>
<main aria-label="Scene"></main>
<p role="status" id="error" hidden></p>
<script type="module" src="assets/presenter-page.js"></script>
</body>
</html>
`);

  await writeFile(join(DOCS, 'html-preview.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto HTML presenter</title>
<script src="theme.js"></script>
<link rel="stylesheet" href="site.css">
<link rel="stylesheet" href="assets/libretto.css">
</head>
<body class="preview">
<main data-kind="scene"></main>
<p role="status" id="error" hidden></p>
<script type="module" src="assets/html-preview.js"></script>
</body>
</html>
`);

  await writeFile(join(DOCS, 'react-presenter.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto React presenter</title>
<script src="theme.js"></script>
<link rel="stylesheet" href="site.css">
</head>
<body class="preview">
<main></main>
<script type="module">
const requested = new URLSearchParams(location.search).get('app');
const name = requested === 'order' || requested === 'mail' ? requested : 'counter';
const link = document.createElement('link');
link.rel = 'stylesheet';
link.href = 'assets/custom-' + name + '.css';
document.head.append(link);
await import('./assets/custom-' + name + '.js');
</script>
</body>
</html>
`);

  await writeFile(join(DOCS, 'terminal-preview.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto terminal</title>
<link rel="stylesheet" href="assets/terminal.css">
<link rel="stylesheet" href="site.css">
</head>
<body class="terminal-preview">
<main></main>
<script type="module" src="assets/terminal-client.js"></script>
</body>
</html>
`);

  await writeFile(join(DOCS, 'webmcp.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto WebMCP</title>
<script src="theme.js"></script>
<link rel="stylesheet" href="site.css">
<link rel="stylesheet" href="assets/libretto.css">
<script type="module" src="assets/webmcp-preview.js"></script>
</head>
<body class="preview">
<p id="webmcp-status" role="status"></p>
<main aria-label="Scene"></main>
<details id="webmcp-tools" hidden>
  <summary>Browser tools</summary>
  <form class="request">
    <label>Tool <select required></select></label>
    <label>JSON arguments <textarea rows="4" spellcheck="false">{}</textarea></label>
    <button disabled>Call browser tool</button>
  </form>
  <pre class="code" aria-live="polite" tabindex="0"></pre>
</details>
</body>
</html>
`);

  await writeFile(join(DOCS, 'swagger.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>API · Libretto</title>
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${SWAGGER}/swagger-ui.css">
</head>
<body style="margin: 0">
<div id="swagger"></div>
<script src="${SWAGGER}/swagger-ui-bundle.js"></script>
<script type="module" src="assets/swagger.js"></script>
</body>
</html>
`);

  process.stderr.write('Built static site into docs/.\n');
}

await main();
