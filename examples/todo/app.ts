/**
 * The smallest Libretto app worth the name: a to-do list. One scene, at `/`.
 *
 * An app is a function: what a seat sees at an address now. It builds the scene's tree with the library's builders,
 * `action` for something that can be done, attaching to each what doing it does. It never writes a difference, a
 * version or a request: the library's server makes those (server.ts).
 */
import { action, type App, type JsonGroup } from '../../src/index.ts';

type Todo = { id: string; text: string; done: boolean };

export function openTodos(): App<string> {
  const todos: Todo[] = [{ id: 't1', text: 'Buy bread', done: false }];
  let next = 2;

  return () => ({
    tree: {
      todos: todos.map(todo => ({
        id: todo.id,
        text: todo.text,
        done: todo.done,
        finish: action({ description: 'Marks it done.', off: todo.done ? 'It is done already.' : undefined }, () => {
          todo.done = true;
        }),
        remove: action({ description: 'Takes it off the list.', effect: 'destroy' }, () => {
          todos.splice(todos.indexOf(todo), 1);
        }),
      })),
      add: action({
        title: 'Add a to-do',
        description: 'Puts a new to-do at the end of the list.',
        input: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 140 } }, required: ['text'] },
      }, (input: JsonGroup) => {
        todos.push({ id: `t${next++}`, text: input.text as string, done: false });
      }),
    },
  });
}
