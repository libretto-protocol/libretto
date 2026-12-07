/**
 * A measurement, not a test: what it costs a writer to write an app's data node by node, each value, group and list
 * in its one form, against handing it on with `data()` to be written as it is.
 *
 * The value is a game's view of the kind a world sends at a tick: 2,000 pieces, each a small group, and a log of 500
 * lines. Each way of writing it is run 200 times after 50 runs to warm up, and the middle time of the 200 is given.
 * Run it with `node measure/writing.ts`. The numbers are of one machine and one engine.
 */
import { data, write, type Built } from '../src/index.ts';

declare const performance: { now(): number };
declare const console: { log(line: string): void };

const pieces: Built[] = [];
for (let index = 0; index < 2000; index++) pieces.push({ id: `p${index}`, kind: index % 3 === 0 ? 'scout' : 'guard', x: index * 1.5, y: 4000 - index, heading: index % 360, team: index % 2 === 0 ? 'red' : 'blue', alive: index % 7 !== 0 });
const log: Built[] = [];
for (let index = 0; index < 500; index++) log.push(`Piece p${index} moved to ${index * 3}, ${index * 5} and saw nothing new.`);
const view: Built = { tick: 4821, pieces, log, scores: { red: 12, blue: 9 } };

function middle(run: () => string): number {
  for (let round = 0; round < 50; round++) run();
  const times: number[] = [];
  for (let round = 0; round < 200; round++) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return times[100] as number;
}

const text = JSON.stringify(view);
const ways: Array<[string, () => string]> = [
  ['JSON.stringify of the value, the engine alone', () => JSON.stringify(view)],
  ['write() of the value handed on with data()', () => write({ view: data(view as never, { description: 'A tick of the world.' }) })],
  ['write() of the value, node by node', () => write({ view })],
];
console.log(`The value is ${text.length} characters of JSON.`);
for (const [name, run] of ways) console.log(`${middle(run).toFixed(3)} ms  ${name}`);
