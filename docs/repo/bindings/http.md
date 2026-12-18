# Libretto over HTTP

Working draft. 5 December 2026. For [spec.md](../spec.md), working draft, version 0.

This document says how the requests of spec section 6 are written in HTTP's own terms: a scene is a resource at its address, and each of its actions a resource under it. Any HTTP client reaches an app this way, curl as well as a program generated from its OpenAPI document. A reader that wants every request, a watch's notices among them, uses the messages binding ([messages.md](messages.md)), which also rides HTTP.

It replaces the draft of 4 December 2026, which wrote an act as a `POST` to the scene's own address with the path in the body, carried `since`, `wait` and the rest in headers, followed a scene as an event stream, and made a second, plain API from an app's map. None of that is in this binding.

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as RFC 2119 defines them.

The reference library serves REST with `app.serve(port, 'rest', {context})`. A server of one's own can mount `app.handler(rest(), http({path}))`.

## 1. A scene and its actions are resources

| | |
| --- | --- |
| A read | `GET` of the scene's address: `GET /orders/42` |
| An act | `POST` to the action's path under the address: `POST /orders/42/items/b7/remove` |
| A check | The same `POST`, with `Libretto-Request: check` |

An action's path (spec 3.8) follows its scene's address, one step a path segment, a row's step being its `id` and a step to a named part's own member keeping its `$` (`/orders/42/desk/$say`). Each segment is percent-encoded as a URL's path is; a `$` may be written as it is or as `%24`.

**Under a path.** A server MAY give the binding a path of its own, such as `/libretto`: then `/libretto` is the scene at `/`, `/libretto/increment` the scene at `/increment`, and every address the binding gives out says so, each link's `to` in a tree and the address of `moved`. The addresses of the protocol stay as they are.

**Which scene a path names.** The scenes the binding knows are the ones the server lists (spec 6.9), including
templates such as `/orders/{number}`. The longest matching scene prefix owns the path. At equal length, a literal
segment wins at the first position where one route has a literal and the other has a parameter. For example,
`/orders/new` wins over `/orders/{number}` for `GET /orders/new`. Two templates that differ only in parameter names
are equivalent and cannot both be listed. With scenes at `/` and `/orders/{number}`, `POST /orders/42/pay` takes the
action `pay` at the concrete address `/orders/42`.

Split a path into segments before decoding each segment once. The reference library takes string parameters as
decoded segments and integers in decimal form (`0` or digits without a leading zero, with a minus sign for negative
values), within JavaScript's safe integer range. String parameters must be nonempty and may contain neither a slash,
backslash, control character, nor a whole segment of `.` or `..`. A parameter that fails to decode or fit is unavailable
as a scene. The binding never retries another route after selecting one. The address supplied to the protocol is the
concrete scene prefix. The action path is the remaining decoded steps.

**What is not the binding's.** A path under no scene's address, and any method but `POST` on a path below a scene's, is left to the server, which may serve its own resources beside the app's (a health check, its own documents) and answers `404` where it has none. A scene's own address takes only `GET`, and answers any other method `405` with `Allow: GET`.

## 2. A read

`200`, its body the read's answer as JSON (spec 6.1), and the version as the entity tag: `ETag: "<version>"`. A scene is what one seat is shown, so a read says `Cache-Control: private, no-cache`.

Another address is `200` with `{"moved": "<the path that reaches it>"}`, not a redirect: a client that follows redirects by itself would go there without the reader learning that its address changed.

A read is always whole: this binding has no `since`, `wait`, `settled`, `part` or `last` (section 7).

## 3. An act and a check

The body is the action's arguments, a JSON object, or nothing where it takes none. A body that is not JSON, or JSON that is not an object, is refused with the code `invalid`.

An act that was taken is answered `200`, its body the act's answer (spec 6.2) and its version the entity tag. A check that finds nothing is answered `200` with `{"ok": true}`.

**The version the seat acted on is `If-Match`.** An act that says `If-Match: "<version>"` is taken only where the scene, as this seat reads it, is at that version now, and is refused with `412` and the code `stale` otherwise; `*` holds for any scene that is there. This is HTTP's own rule (RFC 9110, 13.1.1), stricter than spec 6.2's `at`, which lets a server judge which changes count: over this binding no change is let through. A reader that wants the server's judgment uses the messages binding, where `at` is carried as it is.

The binding has no `key` (section 7).

## 4. A refusal

A refusal is a problem document (RFC 9457): `Content-Type: application/problem+json`, its body the refusal of spec 6.3 with the problem document's `status` and `detail` beside it, `detail` being the refusal's `sentence`.

| Code | Status |
| --- | --- |
| `off` | `409 Conflict` |
| `invalid` | `422 Unprocessable Content` |
| `gone` | `404 Not Found` |
| `stale` | `412 Precondition Failed` |
| `forbidden` | `403 Forbidden` |
| any other | `422 Unprocessable Content` |

A refused read is answered the same way.

## 5. Who the seat is

A server decides a request's seat from its credentials: a token in `Authorization`, a cookie, a client's certificate. A server MUST NOT take a seat from a header the caller merely writes, such as a name. A request that proves no seat the server knows is answered `401`, as a problem document whose code is `refused` where the server says why, and before the app sees it. A body larger than the server takes is `413`.

**On the same computer,** a program reaches the server over a Unix domain socket in place of a port: the same requests and answers, and the socket file's permissions say who may connect. Its URL is written as Python's `requests-unixsocket` writes it, `http+unix://` and the socket's path with each `/` as `%2F`: `http+unix://%2Frun%2Fapp.sock/orders/42`.

## 6. The OpenAPI document

A server MAY describe the binding in an OpenAPI document (3.1), made from the scenes' shapes (spec 6.9) and from nothing else, so that it shows every reader the same: a `GET` for each listed scene, with its tree's schema; a `POST` for each action, with its arguments' schema, its value's schema, its refusals by status, and its `effect` as `x-effect`. A template supplies required path parameters to its `GET` and action operations. Where its
tree shape is unknown, the `GET` can still describe the address and its parameters. The reference library serves it at `/.libretto/openapi.json` under the binding's path. The `swagger` option also serves Swagger UI at `/.libretto/api`. The prefix `/.libretto` is reserved.

### The HTTP shell

Run `libretto examples/counter/app.ts engage rest --context userName=Reader` for a local module, or
`libretto localhost:8791/rest engage rest` for an existing REST mount. Both print a local Swagger UI URL.
Swagger and the shell use the same app and the headers given with `--header`. Swagger UI loads its assets from a CDN.
For a remote app the UI reads the mount's `/.libretto/openapi.json`.

Enter a request line and any headers. A blank line ends the headers. For a POST, type the JSON body and a final blank line.
This request increases Counter by two.

```http
POST /counterOne/increment
Content-Type: application/json

{"step":2}

```

On a terminal, the shell highlights the status and header names, and indents and colors JSON response bodies.
Set `NO_COLOR=1` to keep indentation with plain text. Redirected output keeps the original response body.

Follow it with `GET /counterOne` and a blank line to read the new count. Type `:quit` to close the session.

## 7. Not yet

- **Queries.** Scene matching uses the request path. The query is carried with the scene's address, where it gives the scene's query parameters (spec 6.9); the OpenAPI document lists them.
- **Differences and held reads.** `since`, `wait`, `settled`, `part` and `last` have no place yet; a reader that needs them uses the messages binding.
- **A key,** by `Idempotency-Key`, for an act sent again.
- **`HEAD`,** and `304` for a read whose `If-None-Match` names the version now.
- **Following a scene.** HTTP has no way for the server to send unasked here; a reader reads again.
- **A browser on another origin,** which needs the server to answer CORS.
- **A media type** of the protocol's own. Until it has a name, every answer is `application/json`.
