/** Two scenes, each with a counter of its own: one goes up from 0, the other down from 100. */
import { action, link, scene, type Scene } from '../../src/index.ts';

export type Context = { readonly userName: string };

const STEP = { type: 'object', properties: { step: { type: 'integer', minimum: 1 } }, required: ['step'] };

let up = 0;
let down = 100;

export const incrementScene: Scene<Context> = scene('increment', ({ userName }) => ({
  greeting: `Welcome ${userName}`,
  counter: up,
  increment: action(({ step }: { step: number }) => { up += step; }, { input: STEP }),
  decrementScene: link(decrementScene),
}));

export const decrementScene: Scene<Context> = scene('decrement', ({ userName }) => ({
  greeting: `Welcome ${userName}`,
  counter: down,
  decrement: action(({ step }: { step: number }) => { down -= step; }, { input: STEP }),
  incrementScene: link(incrementScene),
}));

export const unauthorizedScene: Scene<Context> = scene('unauthorized', ({ userName }) => ({
  greeting: `Not you, ${userName}`,
}));
