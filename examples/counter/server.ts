/** The counter's scenes over HTTP, on http://127.0.0.1:8790. The server, who is asking and the routes are the app's. */
import { createServer, type IncomingMessage } from 'node:http';
import { toHTTP } from '../../src/index.ts';
import { decrementScene, incrementScene, unauthorizedScene } from './app.ts';

const endpoints = toHTTP([unauthorizedScene, incrementScene, decrementScene]);

const bodyOf = async (req: IncomingMessage): Promise<string> => {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
};

createServer(async (req, res) => {
  const userName = req.headers.authorization ?? 'stranger';
  const [status, headers, body] = userName === 'Jar Jar'
    ? await endpoints['GET /unauthorized']!({ userName }, { status: 401 })
    : await endpoints[`${req.method} ${req.url}`]?.({ userName }, { body: await bodyOf(req), headers: req.headers }) ?? [404, {}, ''];
  res.writeHead(status, headers).end(body);
}).listen(8790, '127.0.0.1');
