/** What the tests share: the order of spec 4.4, a clock moved by hand, and a way to let pending work run. */
import { action, link, type After, type BuiltObject } from '../src/index.ts';

/** The order of spec 4.4, as the spec writes it. */
export const ORDER = `{
  "order": { "number": 42, "status": "paid", "total": "38.00 EUR" },
  "customer": { "$": "link", "to": "/customers/7", "name": "A. Reader" },
  "items": [
    {
      "id": "a1",
      "name": "Tea, 250 g",
      "quantity": 2,
      "remove": { "$": "action", "description": "Takes this item out of the order." }
    },
    {
      "id": "b7",
      "name": "Teapot",
      "quantity": 1,
      "remove": { "$": "action", "description": "Takes this item out of the order." }
    }
  ],
  "add": {
    "$": "action",
    "title": "Add an item",
    "description": "Adds an item to the order.",
    "input": {
      "type": "object",
      "properties": {
        "name": { "type": "string", "minLength": 1 },
        "quantity": { "type": "integer", "minimum": 1 }
      },
      "required": ["name"]
    }
  },
  "pay": {
    "$": "action",
    "description": "Pays for the order.",
    "off": "The order is already paid."
  }
}`;

/** The same text with no space in it. None of its keys reads as a whole number, so the engine keeps its order. */
export const orderText = (): string => JSON.stringify(JSON.parse(ORDER));

/** The same order as a server builds it. */
export const builtOrder = (): BuiltObject => ({
  order: { number: 42, status: 'paid', total: '38.00 EUR' },
  customer: link('/customers/7', { name: 'A. Reader' }),
  items: [
    { id: 'a1', name: 'Tea, 250 g', quantity: 2, remove: action({ description: 'Takes this item out of the order.' }) },
    { id: 'b7', name: 'Teapot', quantity: 1, remove: action({ description: 'Takes this item out of the order.' }) },
  ],
  add: action({
    title: 'Add an item',
    description: 'Adds an item to the order.',
    input: { type: 'object', properties: { name: { type: 'string', minLength: 1 }, quantity: { type: 'integer', minimum: 1 } }, required: ['name'] },
  }),
  pay: action({ description: 'Pays for the order.', off: 'The order is already paid.' }),
});

/** A clock moved by hand: `after` is what a server waits with, and `pass` lets that much time go by. No timer runs. */
export function handClock(): { after: After; pass(milliseconds: number): void } {
  let now = 0;
  const waits: Array<{ at: number; run: () => void }> = [];
  return {
    after: (milliseconds, run) => {
      const wait = { at: now + milliseconds, run };
      waits.push(wait);
      return () => {
        const index = waits.indexOf(wait);
        if (index >= 0) waits.splice(index, 1);
      };
    },
    pass: milliseconds => {
      now += milliseconds;
      for (const wait of waits.filter(each => each.at <= now)) {
        waits.splice(waits.indexOf(wait), 1);
        wait.run();
      }
    },
  };
}

/** Lets everything that can run now run. */
export async function flush(): Promise<void> {
  for (let turn = 0; turn < 50; turn++) await Promise.resolve();
}

/** Freezes a value all through, so that writing to any part of it throws. */
export function frozen<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const member of Object.values(value)) frozen(member);
  }
  return value;
}
