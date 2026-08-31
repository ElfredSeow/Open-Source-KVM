/*
 * Pins the TypeScript config parser against the example configurations the
 * project ships, which the C++ parser in src/lib/server/Config.cpp is the
 * authority on.
 *
 * These caught two genuinely broken example files: the aliases sections in
 * example-basic and example-advanced were written the wrong way round, and
 * example-advanced's links section still referenced screens from an older
 * version of the file. Running barriers against them confirmed the C++ parser
 * rejected them too, with the same message and line number this parser gives.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { parse } from '../src/config/parse.js';
import { serialize } from '../src/config/serialize.js';

const EXAMPLES = [
  'barrier.conf.example',
  'barrier.conf.example-advanced',
  'barrier.conf.example-barebones',
  'barrier.conf.example-basic',
] as const;

describe('shipped example configurations', () => {
  for (const name of EXAMPLES) {
    it(`parses doc/${name}`, () => {
      const text = readFileSync(new URL(`../../doc/${name}`, import.meta.url), 'utf8');
      expect(() => parse(text)).not.toThrow();
    });

    it(`round-trips doc/${name} without losing anything`, () => {
      const text = readFileSync(new URL(`../../doc/${name}`, import.meta.url), 'utf8');
      const first = parse(text);
      const second = parse(serialize(first));

      // Compared as sets, because the serializer groups links by screen while
      // the parser keeps file order. Order within the links section carries no
      // meaning -- the C++ parser accepts either -- so requiring it to match
      // would be testing the formatter, not the data.
      const links = (model: ReturnType<typeof parse>) =>
        [...model.links].map((l) => JSON.stringify(l)).sort();

      expect(links(second)).toEqual(links(first));
      expect({ ...second, links: [] }).toEqual({ ...first, links: [] });
    });

    it(`serializes doc/${name} to a stable form`, () => {
      // The property a configuration studio actually needs: opening a file and
      // saving it twice must not keep rewriting it. Without this, every save
      // would produce a fresh diff.
      const text = readFileSync(new URL(`../../doc/${name}`, import.meta.url), 'utf8');
      const once = serialize(parse(text));
      const twice = serialize(parse(once));
      expect(twice).toBe(once);
    });
  }
});
