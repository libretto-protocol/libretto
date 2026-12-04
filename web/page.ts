/**
 * The page a server gives a browser at a scene's address: one face that is the whole page, reading that address over
 * HTTP, its seat a token kept in the browser. An app's presenters, where it has any, are loaded first
 * (`presenters.ts` beside this file in what the server serves), and register themselves with `present`.
 */
import { httpSeated, type HttpRequest, type HttpResponse } from '../src/http.ts';
import { mount } from './face.ts';
import { presenters } from './present.ts';

const TOKEN = 'libretto-token';
const tokenOf = (): string | undefined => {
  try {
    return localStorage.getItem(TOKEN) ?? undefined;
  } catch {
    return undefined;
  }
};

let unknownSeat = false;
const send = async (request: HttpRequest): Promise<HttpResponse> => {
  const headers: { [name: string]: string } = {};
  for (const [name, value] of Object.entries(request.headers)) if (value !== undefined) headers[name] = value;
  // No cache: a browser holds back a request to a URL while another to it is still waiting, and a read is often held.
  const response = await fetch(request.target, { method: request.method, headers, cache: 'no-store', ...(request.body === undefined ? {} : { body: request.body }) });
  if (response.status === 401) unknownSeat = true;
  return { status: response.status, headers: {}, body: await response.text() };
};

function askSeat(): void {
  const given = prompt('Your token for this app (sent as Authorization: Bearer). Leave it empty to forget it.', tokenOf() ?? '');
  if (given === null) return;
  try {
    if (given.trim() === '') localStorage.removeItem(TOKEN);
    else localStorage.setItem(TOKEN, given.trim());
  } catch { /* a page that cannot keep it asks again next time */ }
  location.reload();
}

const token = tokenOf();
mount(document.getElementById('face') as HTMLElement, {
  seated: httpSeated(send, token === undefined ? {} : { authorization: `Bearer ${token}` }),
  address: `${location.pathname}${location.search}`,
  presenters: presenters(),
  page: true,
  agent: true,
  askSeat,
  seatUnknown: () => unknownSeat,
});
