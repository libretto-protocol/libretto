/** What the map, plain API and session tests share: a small app of items, and its map. */
import { action, conversation, type App, type AppMap, type JsonGroup, type MappedAction, type Outcome } from '../src/index.ts';

const ADD: MappedAction = { title: 'Add', description: 'Adds an item.', input: { type: 'object', properties: { name: { type: 'string', minLength: 1 } }, required: ['name'] }, output: { type: 'object', properties: { id: { type: 'string' } } } };
const REMOVE: MappedAction = { description: 'Removes it.', effect: 'destroy' };
const RENAME: MappedAction = { description: 'Renames it.', input: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } };
const SAY: MappedAction = { description: 'Says a message.', input: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } };

export const MAP: AppMap = {
  title: 'Items',
  scenes: {
    '/': {},
    '/items': {
      title: 'The items',
      state: { type: 'object', properties: { items: { type: 'array' } } },
      actions: { add: ADD, 'items[].remove': REMOVE, close: { description: 'Closes the list.' }, open: { description: 'Opens a new list.' }, 'desk.say': SAY },
    },
    '/items/{id}': { params: { id: { type: 'string' } }, actions: { rename: RENAME } },
  },
};

export function items(): { state: { items: Array<{ id: string; name: string }>; messages: Array<{ id: string; text: string; own?: true; speaker?: string }> }; app: App<string> } {
  const state = { items: [{ id: 'a', name: 'Apple' }, { id: 'b', name: 'Bread' }], messages: [] as Array<{ id: string; text: string; own?: true; speaker?: string }> };
  let next = 1;
  const app: App<string> = address => {
    if (address === '/') return { moved: '/items' };
    if (address === '/items') {
      return {
        tree: {
          items: state.items.map(item => ({ id: item.id, name: item.name, remove: action(REMOVE, () => { state.items = state.items.filter(each => each !== item); }) })),
          add: action(ADD, (input: JsonGroup): Outcome => {
            const id = `n${next++}`;
            state.items.push({ id, name: input.name as string });
            return { value: { id } };
          }),
          close: action({ description: 'Closes the list.', off: 'The list is open for good.' }, () => {}),
          open: action({ description: 'Opens a new list.' }, (): Outcome => ({ moved: '/items/new' })),
          desk: conversation({
            messages: state.messages.map(message => ({ id: message.id, text: message.text, status: 'said', ...(message.own ? { own: true } : {}), ...(message.speaker === undefined ? {} : { speaker: message.speaker }) })),
            say: action(SAY, (input: JsonGroup) => {
              state.messages.push({ id: `m${state.messages.length + 1}`, text: input.text as string, own: true });
              state.messages.push({ id: `m${state.messages.length + 1}`, text: 'Noted.', speaker: 'Desk' });
            }),
          }),
        },
      };
    }
    const one = /^\/items\/(\w+)$/.exec(address);
    const found = one === null ? undefined : state.items.find(item => item.id === one[1]);
    if (found === undefined) return { refused: `There is nothing at ${address}.`, code: 'gone' };
    return { tree: { name: found.name, rename: action(RENAME, (input: JsonGroup) => { found.name = input.name as string; }) } };
  };
  return { state, app };
}
