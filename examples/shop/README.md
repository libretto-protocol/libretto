# A small shop, end to end

A fuller example than [the to-do list](../todo/README.md): several scenes and links between them, two seats (a customer and the shop's clerk), rows with actions, an action that cannot be undone, a talk whose reply is written word by word, a map of its scenes for a plain web API, and a face of its own.

| File | What it is |
| --- | --- |
| [app.ts](app.ts) | The app: every scene, what each action does, and `SHOP_MAP`, the map of its scenes. Each action is declared once in the map and the scene's tree spreads it, so the two cannot differ. |
| [http.ts](http.ts) | The app over HTTP: the browser face with the shop's presenter, the plain web API and its OpenAPI document, and a server for the terminal. |
| [stdio.ts](stdio.ts) | The app over the Model Context Protocol, for a model's host to start. |
| [presenters.ts](presenters.ts) | The shop's own face for an order: a receipt. |
| [walk.ts](walk.ts) | A script that walks one reader through the shop and prints each request and answer. |
| [mcp-walk.ts](mcp-walk.ts) | The same, as a model's host would send its messages. |

From the repository's folder, with Node 26:

```bash
node examples/shop/http.ts
```

A request says its seat with `Authorization: Bearer customer` or `Authorization: Bearer clerk`, the example's fixed words. A real app checks a real credential there.

## A person, in a browser

Open http://127.0.0.1:8787/orders/42. The face asks who you are: give `customer`. An order is drawn by the shop's presenter, as a receipt; `node examples/shop/http.ts --plain` shows the face's own drawing instead. Ask the desk a question and watch the reply arrive word by word.

## A person, at a terminal

```bash
node node/terminal.ts http://127.0.0.1:8787 /orders/42 --token customer
```

## A program, through the plain web API

```bash
curl -H 'Authorization: Bearer customer' http://127.0.0.1:8787/orders/42
```

```bash
curl -H 'Authorization: Bearer customer' -d '{"name":"Strainer"}' http://127.0.0.1:8787/orders/42/add
```

The OpenAPI document is at http://127.0.0.1:8787/.libretto/openapi.json, and Swagger UI for it at http://127.0.0.1:8787/.libretto/api: **Authorize** with `customer`, then **Try it out** on any operation.

## A model

```bash
node examples/shop/stdio.ts
```

Started by a model's host. With the map, each action is a tool of its own as well: `orders_add` takes the order's `number` and the item's `name`.

## Without a server

```bash
node examples/shop/walk.ts
```

```bash
node examples/shop/mcp-walk.ts
```
