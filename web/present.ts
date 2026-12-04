/**
 * Where an app's presenters register themselves for the page a server gives a browser: an app's module calls
 * `present` for each scene template or part name it draws its own way, and the page asks `presenters` once they have.
 */
import type { Presenter } from './face.ts';

const registered: { [target: string]: Presenter } = {};

/** Draws a scene (a template such as `/orders/{number}`) or a named part (a name such as `example.gauge`) with a presenter. */
export function present(target: string, presenter: Presenter): void {
  registered[target] = presenter;
}

/** The presenters registered so far. */
export const presenters = (): { readonly [target: string]: Presenter } => ({ ...registered });
