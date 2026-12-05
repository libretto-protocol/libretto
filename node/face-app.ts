/**
 * The face as a page a host draws in a conversation (bindings/mcp.md section 7c): one HTML document that holds all it
 * needs, since a host's frame loads nothing from elsewhere. It is given to the binding as its option `face`:
 *
 *     const binding = mcp(server, { name, version, face: await faceApp({ presenters: 'examples/shop/presenters.ts' }) });
 *
 * It is built here, with esbuild, from the face (web/app.ts), its look and an app's presenters.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export type FaceAppOptions = {
  /** An app's presenters: a module, by its path in this package, that registers each with `present` (web/present.ts). */
  readonly presenters?: string;
};

const PACKAGE = new URL('../', import.meta.url);

/** The face as one HTML document. */
export async function faceApp(options: FaceAppOptions = {}): Promise<string> {
  let esbuild: typeof import('esbuild');
  try {
    esbuild = await import('esbuild');
  } catch {
    throw new Error('Building the face as a page for a host needs esbuild: run pnpm install in the library.');
  }
  const imports = [options.presenters, 'web/app.ts'].filter(path => path !== undefined).map(path => `import ${JSON.stringify(`./${path}`)};`).join('\n');
  const built = await esbuild.build({
    // The presenters first, so that each has registered itself before the face looks for it.
    stdin: { contents: imports, resolveDir: fileURLToPath(PACKAGE), sourcefile: 'face-app-entry.ts', loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'none',
  });
  const script = (built.outputFiles[0]?.text ?? '').replace(/<\/script/gi, '<\\/script');
  const look = await readFile(new URL('web/face.css', PACKAGE), 'utf8');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto</title>
<style>
${look}
</style>
</head>
<body><main id="face"></main>
<script type="module">
${script}
</script>
</body>
</html>
`;
}
