# Libretto as a single-page app

The command serves a browser page drawn by `webPresenter` and a messages endpoint on the same origin. The browser follows scenes and sends actions through that endpoint. JavaScript is required.

```sh
libretto examples/counter/app.ts serve 8793 spa
```

Open `http://127.0.0.1:8793/`. A listener path such as `127.0.0.1:8793/demo` mounts the page there and its messages endpoint at `/demo/.libretto/messages`. Scene addresses are in the page's fragment. `Ctrl+C` stops the server. Building the page needs esbuild installed beside Libretto.

The endpoint takes requests from the same origin. A stdio target is one connection to one seat, shared by visitors to that served page.

To choose a temporary local port and open the page in a browser, use `libretto <target> engage spa`. The server runs until stopped.
