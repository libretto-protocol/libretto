/**
 * The shop's plain web API in Swagger UI, with no server: the shop runs in this page, and every request Swagger UI
 * sends to the API's address is answered here by the plain API made from the shop's map (src/plain.ts), the same
 * code a server runs. Everything else goes out as it would.
 *
 * Swagger UI is loaded from a CDN by this page only. The library has no dependency.
 */
import { plain, serve, type After, type JsonGroup } from '../src/index.ts';
import { SHOP_MAP, openShop, type Seat } from '../examples/shop/app.ts';

const SWAGGER = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';
const BASE = `${location.origin}/api`;

const after: After = (milliseconds, run) => {
  const timer = setTimeout(run, milliseconds);
  return () => clearTimeout(timer);
};
const shop = openShop(() => server.changed());
const server = serve(shop.app, { after, checked: true, map: SHOP_MAP });
setInterval(() => { shop.writeWord(); }, 330);
const api = plain(server, SHOP_MAP, { title: 'A small shop', version: '0.1.0' });

// A request to the API's address is answered here. Its seat is the bearer token it carries, the customer where none.
const SEATS: { readonly [token: string]: Seat } = { customer: 'reader', clerk: 'clerk' };
const sent = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const request = new Request(input, init);
  if (!request.url.startsWith(`${BASE}/`) && request.url !== BASE) return sent(input, init);
  const url = new URL(request.url);
  const headers: { [name: string]: string } = {};
  request.headers.forEach((value, name) => { headers[name] = value; });
  const token = (headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const seat = SEATS[token] ?? 'reader';
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text();
  const answer = await api.handle(seat, {
    method: request.method,
    target: `${url.pathname.slice('/api'.length) || '/'}${url.search}`,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  const empty = answer.body === '' || answer.status === 204 || answer.status === 304;
  return new Response(empty ? null : answer.body, { status: answer.status, headers: answer.headers });
};

// The document, with the API's address and a way to say the seat.
const document_ = {
  ...api.openapi,
  servers: [{ url: BASE, description: 'The shop, running in this page' }],
  components: {
    ...(api.openapi.components as JsonGroup),
    securitySchemes: { seat: { type: 'http', scheme: 'bearer', description: 'The seat: `customer` (where none is given) or `clerk`.' } },
  },
  security: [{ seat: [] }],
};

const script = document.createElement('script');
script.src = `${SWAGGER}/swagger-ui-bundle.js`;
script.onload = () => {
  (window as unknown as { SwaggerUIBundle: (options: object) => void }).SwaggerUIBundle({
    spec: document_,
    dom_id: '#swagger',
    tryItOutEnabled: true,
    displayRequestDuration: true,
    defaultModelsExpandDepth: 0,
  });
};
document.head.append(script);
