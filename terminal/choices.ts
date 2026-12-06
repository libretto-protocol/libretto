import { isList, isObject } from '../src/json.ts';
import type { Json } from '../src/types.ts';

export type Choice = { value: Json; label: string };

export function choicesOf(schema: Json | undefined): Choice[] {
  if (!isObject(schema)) return [];
  const label = (value: Json) => typeof value === 'string' ? value : JSON.stringify(value);
  if (isList(schema.enum)) return schema.enum.map(value => ({ value, label: label(value) }));
  const options = schema.oneOf ?? schema.anyOf;
  if (!isList(options)) return [];
  const choices: Choice[] = [];
  for (const option of options) {
    if (!isObject(option) || option.const === undefined) return [];
    choices.push({ value: option.const, label: typeof option.title === 'string' ? option.title : label(option.const) });
  }
  return choices;
}
