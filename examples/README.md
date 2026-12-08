# Examples

The website's showcase runs these files. Three apps, each one `app.ts` beside
the custom React presenter that draws it:

| Folder | App |
| --- | --- |
| [counter](counter/app.ts) | A home and two scenes that change one count. |
| [shop](shop/app.ts) | Orders, customers and a desk that answers word by word. |
| [mail](mail/app.ts) | Folders, threads and a composer with drafts. |

## Serve an app

```bash
node examples/server.js examples/shop/app.ts
```

[server.js](server.js) serves the module it is given on port 8080 (or `PORT`):
HTML at `/html`, REST at `/rest` with Swagger, MCP at `/mcp` with the page of
its MCP App built from [clients/mcp-app.js](clients/mcp-app.js), and messages
at `/`.

## Reach it

Each file in [clients](clients) is one door of the showcase. Its first line is
the command that does the same from a terminal, or how to serve the file.

| Who | Door | File |
| --- | --- | --- |
| Humans | Generated web app | [web.js](clients/web.js) |
| | Server-rendered HTML | [html.js](clients/html.js) |
| | Custom React app | [react.jsx](clients/react.jsx), beside the app's `presenter.jsx` |
| SysAdmins | Keyboard terminal | [tui.js](clients/tui.js) |
| | Command line | [cli.js](clients/cli.js) |
| Programs | Messages | [messages.js](clients/messages.js) |
| | Protocol | [protocol.js](clients/protocol.js) |
| | Objects | [objects.js](clients/objects.js) |
| | REST | [rest.js](clients/rest.js) |
| Models | MCP | [mcp.js](clients/mcp.js) |
| | MCP App | [mcp-app.js](clients/mcp-app.js) |
| | WebMCP | [webmcp.js](clients/webmcp.js) |

## Types

An action written short, `increment: ({step = 1}) => …`, takes its input's
schema from its code: its defaults, or its TypeScript types. An action whose
input says more than types can (a title, a bound) gives it whole with
`action(fn, {input})`. `server.js` and the `libretto` command read the types as
they start. To see or keep them as a file, which is not committed:

```bash
node node/cli.ts types examples/counter/app.ts --out examples/counter/app.types.json
```
