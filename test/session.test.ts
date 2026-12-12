import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Session, serve, type SimpleServer } from '../src/index.ts';
import { flush, handClock } from './helpers.ts';
import { items } from './map-fixture.ts';

/** A session on the items app, its printed text kept, its reads held on a clock that never moves. */
function session(): { said: string[]; session: Session; server: SimpleServer<string>; state: ReturnType<typeof items>['state'] } {
  const { state, app } = items();
  const server = serve(app, { after: handClock().after });
  const said: string[] = [];
  const seated = server.seat('ada');
  const one = new Session(seated, '/items', { say: text => said.push(text), pause: () => Promise.resolve() });
  return { said, session: one, server, state };
}

test('a session prints the page whole, then only what changed, and says what a line cannot do', async () => {
  const { said, session: one, server } = session();
  await one.start();
  assert.match(said[0] as string, /^\/items\n\nitems\n {2}1\. name: Apple\n {2}2\. name: Bread\n/);
  assert.match(said[0] as string, /\/items\.remove <row> {2}Removes it\. It cannot be undone\./);

  said.length = 0;
  await one.handle('/add Cheese');
  assert.deepEqual(said, ['It gave {"id":"n1"}.', 'Changed:\nitems\n  1. name: Apple\n  2. name: Bread\n  3. name: Cheese']);

  said.length = 0;
  await one.handle('/close');
  await one.handle('/sell');
  await one.handle('hello');
  await one.handle(':nothing');
  assert.deepEqual(said, [
    'The list is open for good.',
    'There is no command /sell here. :help lists them.',
    'A line here starts with / for a command or : for the terminal. :help lists them.',
    'The terminal has no :nothing. :help lists what it has.',
  ]);
  one.running = false;
  server.changed();
  await flush();
});

test('in a conversation a message is said, the line typed is not printed twice, and :back and :open move between scenes', async () => {
  const { said, session: one, server } = session();
  await one.start();
  said.length = 0;
  await one.handle('/desk');
  assert.match(said[0] as string, /^desk \(a conversation\)\n\nNothing has been said yet\./);
  assert.equal(one.inConversation, true);

  said.length = 0;
  await one.handle('Is bread fresh?', true);
  assert.deepEqual(said, ['Desk> Noted.']);
  said.length = 0;
  await one.handle('Again?', false);
  assert.deepEqual(said, ['You> Again?', 'Desk> Noted.']);

  said.length = 0;
  await one.handle(':back');
  assert.equal(one.inConversation, false);
  assert.match(said[0] as string, /^\/items\n/);
  said.length = 0;
  await one.handle(':open /items/b');
  assert.match(said[0] as string, /^\/items\/b\n\nname: Bread/);
  await one.handle(':back');
  await one.handle(':open /items/zz');
  assert.equal(said[said.length - 1], 'There is nothing at /items/zz.');
  one.running = false;
  server.changed();
  await flush();
});
