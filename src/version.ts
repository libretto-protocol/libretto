/**
 * A version made from a tree's own content: the same tree always gets the same version, with nothing remembered.
 *
 * It is what lets a server keep nothing between requests (spec 6.1). A server that counted its versions would have
 * to remember the count, and one that lost it could name two states alike. Made from the content, a version is the
 * same on a server that has just started and on another server that holds the same state.
 *
 * The version is 64 bits of a hash that is quick and is not cryptographic. Two states of one scene get the same
 * version by chance about once in 2^64 pairs. Someone who can write into a scene could look for two states that
 * collide on purpose, and a reader holding one would then not be told of the other. A server whose scenes carry what
 * an opponent writes makes its versions its own way, as Vili's engine does; the library's scenes use this hash.
 */
import { writeJson } from './json.ts';
import type { JsonGroup } from './types.ts';

const hex = (value: number): string => (value >>> 0).toString(16).padStart(8, '0');

/** The version of a tree of the written form: 16 hexadecimal digits made from its text. */
export function versionOf(tree: JsonGroup): string {
  const text = writeJson(tree);
  let low = 0xdeadbeef | 0;
  let high = 0x41c6ce57 | 0;
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    low = Math.imul(low ^ unit, 2654435761);
    high = Math.imul(high ^ unit, 1597334677);
  }
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  return hex(high) + hex(low);
}
