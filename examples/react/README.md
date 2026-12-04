# The shop, in React

The example shop ([../shop](../shop/README.md)) with a client written as a React team would write one: its own components, its own look, its own routes. What it shows and what can be done come from the shop's scenes, read over HTTP.

It has its own `package.json`, so React and Vite never become the library's dependencies. It takes the library from this repository's source.

## Run it

In one terminal, the shop:

```bash
node examples/shop/http.ts
```

In another, the React app:

```bash
cd examples/react && pnpm install && pnpm dev
```

Then open http://localhost:5173. The app reaches the shop under `/api`, through Vite's proxy, as it would its own backend. It reads as the customer (`Authorization: Bearer customer`).

## What is here

- [src/libretto.ts](src/libretto.ts): `useScene(address)`, a hook over the library's `Reader`. It reads the scene, keeps a read open so that the tree follows the server, and gives `act` and `check`.
- [src/App.tsx](src/App.tsx): the pages. The orders list and one order, with its items, a form to add one, payment, and the desk.

## How the common jobs are done

| Job | Here |
| --- | --- |
| Load data | `useScene('/orders/42')` gives the tree. |
| After a mutation | Nothing. `act` sends the version it was chosen on, and the answer's changes are applied to the tree. |
| Changes made elsewhere | Shown as they happen. A held read brings them, whether from another door or from the server itself. |
| A button that cannot be used now | `disabled` while its action has `off`, with the server's sentence beside it. No rule is copied into the client. |
| An action that cannot be undone | `effect: 'destroy'` asks first. |
| A form | Its choices come from the action's `input`, and `check` asks the server about it as it is typed. |
| After a create | The act answers `moved`, and the page goes to the new order. |
| Rerendering only what changed | A difference shares every untouched part of the tree, so a `memo` row is skipped when its item is the same object. |

Not done here: optimistic updates (the change shows when the server's answer comes), and a cache shared between pages (each page reads its own scene).
