/**
 * The to-do list, served. Over HTTP it is a browser face, a terminal's server and an API; over input and output it is
 * a model's tools.
 *
 *     node examples/todo/server.ts          HTTP on http://127.0.0.1:8789, or the port PORT says, for a browser, a terminal and curl
 *     node examples/todo/server.ts --mcp    the Model Context Protocol over input and output, for a model's host
 *
 * Everyone is one seat here, `me`: a real app says who a request comes from by checking its credentials.
 */
import { mcp, serve, type After } from '../../src/index.ts';
import { createServer } from 'node:http';
import { handler } from '../../node/http.ts';
import { serveStdio } from '../../node/stdio.ts';
import { openTodos } from './app.ts';

// A way to wait, so that a reader may hold a read until something changes.
const after: After = (milliseconds, run) => {
  const timer = setTimeout(run, milliseconds);
  return () => clearTimeout(timer);
};
const server = serve(openTodos(), { after });

if (process.argv.includes('--mcp')) {
  const binding = mcp(server, { name: 'todos', version: '0.1.0', instructions: 'A to-do list.' });
  await serveStdio(message => binding.handle('me', message));
} else {
  const port = Number(process.env.PORT ?? 8789);
  createServer(handler(server, { seat: () => 'me' })).listen(port, '127.0.0.1');
  process.stderr.write(`The to-do list is on http://127.0.0.1:${port}.\n`);
}
