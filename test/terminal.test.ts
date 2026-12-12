import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerQuestion, ask, changedText, pageText, conversationLines, conversationText, type Answered, type Json, type JsonGroup } from '../src/index.ts';
import { orderText } from './helpers.ts';

/** The order of spec 4.4, with a conversation, a choice and a yes or no added. */
const order = (): JsonGroup => ({
  ...(JSON.parse(orderText()) as JsonGroup),
  wrap: {
    $: 'action',
    description: 'Wraps the order.',
    input: {
      type: 'object',
      properties: {
        paper: { type: 'string', oneOf: [{ const: 'red', title: 'Red paper' }, { const: 'gold', title: 'Gold paper' }] },
        card: { type: 'boolean' },
        count: { type: 'integer' },
      },
    },
  },
  cancel: { $: 'action', description: 'Cancels the order.', effect: 'destroy' },
});

test('a page lists its sections, and its commands with their rows, arguments, why not now, and what cannot be undone', () => {
  const text = pageText('/orders/42', order());
  const lines = text.split('\n');
  assert.equal(lines[0], '/orders/42');
  for (const line of [
    'order: number: 42 · status: paid · total: 38.00 EUR',
    'customer: A. Reader → /customers/7',
    'items',
    '  1. name: Tea, 250 g · quantity: 2',
    '  2. name: Teapot · quantity: 1',
    'Commands',
    '  /customer  Opens it.',
    '  /items.remove <row>  Takes this item out of the order.',
    '  /pay  Pays for the order. (not now: The order is already paid.)',
    '  /cancel  Cancels the order. It cannot be undone.',
    ':help for help.',
  ]) assert.ok(lines.indexOf(line) >= 0, `missing: ${line}\n${text}`);
  assert.match(text, /\/add name=<text> \[quantity=<integer>\]  Adds an item to/);
  assert.match(text, /\/wrap \[paper=<Red paper\|Gold paper>\] \[card=<yes\|no>\] \[count=<integer>\]/);
  // No action shows as state, and a row's `id` is not printed.
  assert.doesNotMatch(text, /"\$"|action|a1|b7/);
});

test('a typed line is read as what it asks for, against the page it is typed on', () => {
  const tree = order();
  const rows: Array<[string, unknown]> = [
    ['/items.remove 2', { act: ['items', 'b7', 'remove'], input: {}, destroy: false }],
    ['/items.remove a1', { act: ['items', 'a1', 'remove'], input: {}, destroy: false }],
    ['/add name="Tea, 250 g" quantity=3', { act: ['add'], input: { name: 'Tea, 250 g', quantity: 3 }, destroy: false }],
    ['/add Teapot', { act: ['add'], input: { name: 'Teapot' }, destroy: false }],
    ['/add quantity=two', { act: ['add'], input: { quantity: 'two' }, destroy: false }],
    ['/wrap paper=2 card=yes count=1', { act: ['wrap'], input: { paper: 'gold', card: true, count: 1 }, destroy: false }],
    ['/wrap paper="Red paper" card=no', { act: ['wrap'], input: { paper: 'red', card: false }, destroy: false }],
    ['/cancel', { act: ['cancel'], input: {}, destroy: true }],
    ['/customer', { open: '/customers/7' }],
    [':open /orders', { own: 'open', words: ['/orders'] }],
    ['hello there', { say: 'hello there' }],
    ['/items.remove', { problem: '/items.remove takes a row of items: its number or its id.' }],
    ['/items.remove 9', { problem: 'There is no row 9 in items.' }],
    ['/add colour=red', { problem: '/add has no argument colour. It takes name, quantity.' }],
    ['/wrap gold', { problem: 'Name each argument of /wrap: [paper=<Red paper|Gold paper>] [card=<yes|no>] [count=<integer>]' }],
    ['/pay now', { problem: '/pay takes no arguments.' }],
    ['/ship', { problem: 'There is no command /ship here. :help lists them.' }],
  ];
  for (const [line, asked] of rows) assert.deepEqual(ask(line, tree), asked, line);
});

test('what changed is each section whose text changed, the commands only where they changed, and nothing where nothing did', () => {
  const before = order();
  assert.equal(changedText(before, order()), undefined);

  const total = { ...before, order: { number: 42, status: 'paid', total: '40.00 EUR' } };
  assert.equal(changedText(before, total), 'Changed:\norder: number: 42 · status: paid · total: 40.00 EUR');

  const { customer: _customer, ...rest } = before;
  const open = { ...rest, pay: { $: 'action', description: 'Pays for the order.' } } as JsonGroup;
  const text = changedText(before, open) as string;
  assert.match(text, /^Changed:\ncustomer: gone\n\nCommands\n/);
  assert.match(text, /\n {2}\/pay {2}Pays for the order\.\n/);
  assert.doesNotMatch(text, /not now/);
});

test('a conversation shows its said messages by who said them, and leaves out a message still being written', () => {
  const desk: JsonGroup = {
    $: 'conversation',
    messages: [
      { id: 'm1', speaker: 'A. Reader', text: 'When does it ship?', status: 'said', own: true },
      { id: 'm2', speaker: 'Desk', text: 'Tomorrow.', status: 'said', ai: true },
      { id: 'm3', speaker: 'Desk', text: 'It was', status: 'failed', reason: 'The model stopped.', ai: true },
      { id: 'm4', speaker: 'Host', text: 'Just you', status: 'said', only: 'A. Reader' },
      { id: 'm5', text: 'The shop closes soon.', status: 'said' },
      { id: 'm6', speaker: 'Desk', text: 'Half a', status: 'writing' },
    ] as Json[],
    say: { $: 'action', description: 'Says a message.', off: 'The desk is answering.' },
  };
  assert.deepEqual(conversationLines(desk), [
    { id: 'm1', text: 'You> When does it ship?' },
    { id: 'm2', text: 'Desk [AI]> Tomorrow.' },
    { id: 'm3', text: 'Desk [AI]> It was (it failed: The model stopped.)' },
    { id: 'm4', text: 'Host> (to A. Reader) Just you' },
    { id: 'm5', text: 'Notice> The shop closes soon.' },
  ]);
  const text = conversationText('desk', desk);
  assert.match(text, /^desk \(a conversation\)\n/);
  assert.match(text, /You cannot speak now: The desk is answering\. :back goes back\.$/);
  assert.doesNotMatch(text, /Half a/);
  assert.match(conversationText('desk', { $: 'conversation', messages: [], open: false }), /Nothing has been said yet\.\n\nThe conversation has ended\./);
});

test('a question for the person is asked as lines read by its schema, and is answered, turned down or set aside', async () => {
  const yesOrNo: JsonGroup = { type: 'object', properties: {} };
  const form: JsonGroup = {
    type: 'object',
    properties: {
      city: { type: 'string', title: 'City' },
      speed: { type: 'string', oneOf: [{ const: 'slow', title: 'Slow' }, { const: 'fast', title: 'Fast' }] },
      boxes: { type: 'integer', default: 1 },
      gift: { type: 'boolean' },
    },
    required: ['city'],
  };
  // What is asked, the lines typed (undefined where the input has ended), and the answer.
  const rows: Array<[string, JsonGroup, Array<string | undefined>, Answered]> = [
    ['a yes', yesOrNo, ['y'], { action: 'accept', content: {} }],
    ['a no', yesOrNo, ['n'], { action: 'decline' }],
    ['the input ended', yesOrNo, [undefined], { action: 'cancel' }],
    ['a form, with a choice by its number, a default and a yes', form, ['Izmir', '2', '', 'y'], { action: 'accept', content: { city: 'Izmir', speed: 'fast', boxes: 1, gift: true } }],
    ['a form asked again where a line does not fit, and one thing left out', form, ['', 'Ankara', '9', 'slow', 'x', '3', ''], { action: 'accept', content: { city: 'Ankara', speed: 'slow', boxes: 3 } }],
    ['a form turned down', form, [':no'], { action: 'decline' }],
    ['a form set aside part way', form, ['Izmir', ':cancel'], { action: 'cancel' }],
  ];
  for (const [name, requestedSchema, typed, expected] of rows) {
    const said: string[] = [];
    const answered = await answerQuestion({ message: 'Where to?', requestedSchema }, { say: text => { said.push(text); }, line: async () => typed.shift() });
    assert.deepEqual(answered, expected, name);
    assert.match(said[0] as string, /Where to\?/, name);
    assert.equal(typed.length, 0, name);
  }
});
