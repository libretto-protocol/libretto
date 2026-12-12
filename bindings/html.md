# Libretto as HTML

The HTML binding presents a scene as a complete page over HTTP. Links navigate to other scenes. Each action is a native form. The browser can read and act with JavaScript disabled.

## Opening an app in the browser

```sh
libretto examples/counter/app.ts engage html --context userName=Reader
```

The command starts a local HTML server, prints its URL and opens the first scene with a concrete address in the default browser. It also accepts a stdio messages target, such as `libretto stdio://vili drive/ engage html`. If the app lists no scenes, it opens `/`. If all scenes take address parameters, the command lists their templates so you can open a concrete URL. Ctrl+C stops the server. Use `--scenes` and `--watch` as with `serve`. For an already running HTML endpoint, `libretto http://127.0.0.1:8793/demo engage html` opens that URL directly.

## Serving an app

```sh
libretto examples/counter/app.ts serve 8793 html --context userName=Reader
```

Open `http://127.0.0.1:8793/`. To mount the same app under a path, use `127.0.0.1:8793/demo` as the target. Links, forms, redirects and the presenter stylesheet stay under the mount.

In Node, use `await app.serve(8793, 'html', {context, presenter: htmlPresenter})`. A server that already listens can call `app.handler(html({presenter: htmlPresenter}), http({path: '/demo'}))` with its context and HTTP request. The context is resolved for each read and submission.

## Pages and forms

A `GET` to a concrete scene address reads the scene and returns UTF-8 HTML, even when the app does not list its scenes. Address parameters use the same decoding and route precedence as the protocol. A moved scene returns a `303` to its new local address. `htmlPresenter` uses the web presenter's stylesheet, served at `/.libretto/presenter.css` below the mount.

Each action posts `application/x-www-form-urlencoded` to the current scene's address. The hidden `action` field carries the action path as a JSON array of strings, including row IDs. The hidden `at` field carries the rendered scene's version. Each argument has its own control named `arg.` followed by the argument name. This keeps names such as `action` available to applications.

The server reads the scene for the current context and looks up the action's input schema. Numeric controls supply numbers, checkboxes supply booleans, choice controls supply the selected schema value by its zero-based index, and object or array controls accept JSON. Optional blank text and number fields are omitted. The protocol validates the decoded arguments and checks the submitted version before acting. The binding accepts same-origin form submissions.

A taken action returns `303 See Other` to the current or moved scene. The next request reads its new state. Refreshing that page repeats the read. A refusal displays the sentence and any field issues with the submitted values. Invalid inputs return `422`, a stale version `412`, a disabled action `409`, a missing action or scene `404`, and a forbidden action `403`. A form without its action and version, or whose action is not a path, returns `400`; a field the action does not take, or an argument given twice, is refused as invalid, `422`. An unsupported form encoding returns `415`.

The HTML presenter remembers successfully submitted arguments for the same browser, scene address and action. For example, Increment can keep a step of `5` while Decrement keeps `2`. The redirect and subsequent visits restore the saved fields. Refused submissions show the attempted edit on that response; the last successful values remain available on the next visit. A field bound to live scene state uses its current value. A changed input schema uses its new defaults. Password and write-only arguments are excluded from memory.

An HTTP-only session cookie with `SameSite=Lax` identifies the browser at this mount. Each HTML handler keeps up to 32 forms per browser and 256 browsers in memory. Forms larger than 8 KiB including their schema and key are skipped. Restarting the handler clears the saved values. With cookies disabled the forms still submit and use their schema defaults after a redirect.

## Conversations

A conversation's `say` form includes every declared argument. When the conversation sets `multiline: true`, its `arg.text` control is a textarea. Enter adds a paragraph and the submit button sends the form.

A conversation appears in scene order. A `sidebar` reserves an edge for its content (spec 7.6). Server-rendered pages use the default web presenter's layout and sizing with JavaScript disabled.

Submitting a conversation's `say` form clears what was typed and redirects to a GET with the conversation path in the `conversation` query parameter. While a message there is being written, the handler briefly waits for it to finish. A longer reply gets a waiting page that refreshes the GET until the full reply is available. The page also links directly back to the scene.

## Presenters

Nothing is drawn without a presenter, and `html()` is always given one by name. `htmlPresenter` has a renderer for each kind (`value`, `group`, `list`, `action`, `link`) and named part (`conversation`, `approval`, `field`, `image`, `sidebar`, `data`). A renderer takes the node and `at`: its `path` and `key`, `draw(child, path)` to draw a child as the presenter does, `form(action, path)` for an action's working form, `list`, `href`, `words` and `scene`, the scene's whole tree. `words` holds the node's own title, description and format (spec 3.7), and a group labels each member by its title or its key. To draw one kind or part another way, spread it and replace that renderer:

```js
import {html, htmlPresenter} from '@viliai/libretto'

const presenter = {
    ...htmlPresenter,
    approval: (node, at) => '<aside>' + htmlPresenter.approval(node, at) + '</aside>',
}

app.handler(html({presenter}), http({path: '/html'}))
```

A listed scene can be drawn its own way under its name in `scenes`. When the app does not list the scene, the presenter draws it. It receives the concrete `address`, the current `tree`, `render(path?)` and `escape(text)`. Return an HTML fragment, synchronously or asynchronously. Calling `render()` draws the scene with the presenter. Calling `render(['increment'])` embeds that action's form with its controls, version and validation feedback. Use `escape` for scene text interpolated into custom markup.

```js
const scenes = {
    counterOne({render}) {
        return `
            <h1>Count up</h1>
            <p>Current count ${render(['counter'])}</p>
            ${render(['increment'])}
            ${render(['reset'])}
            ${render(['homeScene'])}
        `
    },
}

await app.serve(8793, 'html', {
    context: {userName: 'Reader'},
    presenter: htmlPresenter,
    scenes,
})
```

To try it on the Counter example, save `scenes` as the default export of `scenes.js` and run the command below. Follow the Counter One Scene link to see its custom page. The other two scenes are drawn by `htmlPresenter`.

```sh
libretto examples/counter/app.ts serve 8793 html \
    --scenes scenes.js --context userName=Reader
```
