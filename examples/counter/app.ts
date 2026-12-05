/** A counter: one scene, one number, one action. The state lives in memory. */
import { action, type App } from '../../src/index.ts';

export function openCounter(): App<string> {
  let count = 0;
  return () => ({
    tree: {
      count,
      increment: action({ description: 'Adds one.' }, () => {
        count += 1;
      }),
    },
  });
}
