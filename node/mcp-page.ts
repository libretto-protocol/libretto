/**
 * The page of an MCP App (bindings/mcp.md section 7c), built: a browser module that calls `mountMcpApp`, bundled with
 * what it imports and the stylesheets it imports into one HTML document, since a host's frame loads nothing from
 * elsewhere. The document is what the binding's option `page` takes:
 *
 *     mcp({name, version, page: await mcpPage('examples/clients/mcp-app.js')})
 *
 * It bundles with esbuild, which it loads only when called: a server that offers no page needs none.
 */
import { resolve } from 'node:path';

/**
 * One HTML document holding the module at `entry` (a path from the working folder) and its stylesheets. Its body is
 * one empty `<main>`, for the module to draw into.
 */
export async function mcpPage(entry: string): Promise<string> {
  let esbuild: typeof import('esbuild');
  try {
    esbuild = await import('esbuild');
  } catch {
    throw new Error('Building the page of an MCP App needs esbuild: install it beside the library.');
  }
  const { outputFiles } = await esbuild.build({
    entryPoints: [resolve(entry)],
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
    write: false, outdir: 'mcp-page', charset: 'utf8', legalComments: 'none', logLevel: 'silent',
  });
  const of = (end: string): string => outputFiles.filter(each => each.path.endsWith(end)).map(each => each.text).join('\n');
  // Nothing in the script or the stylesheet may end the element it is written in.
  const look = of('.css').replace(/<\/style/gi, '<\\/style');
  const script = of('.js').replace(/<\/script/gi, '<\\/script');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto</title>
<style>${look}
body { margin: 0; padding: 0 12px 12px; }</style>
</head>
<body><main></main>
<script type="module">${script}</script>
</body>
</html>
`;
}
