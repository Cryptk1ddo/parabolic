import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildVectors, formatVectors } from './vectors/build';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'vectors');
const UPDATE = process.env.UPDATE_VECTORS === '1';
const files = buildVectors();

describe('golden vectors', () => {
  for (const [name, value] of Object.entries(files)) {
    it(UPDATE ? `writes ${name}` : `the engine still answers as recorded in ${name}`, () => {
      const path = join(DIR, name);
      if (UPDATE) {
        mkdirSync(DIR, { recursive: true });
        writeFileSync(path, formatVectors(value));
        return;
      }
      expect(existsSync(path), `${name} is missing. Run \`npm run vectors\`.`).toBe(true);
      // Compared as data, so a drift shows the field that moved. If the change is intended, run `npm run vectors` and review the diff.
      expect(JSON.parse(formatVectors(value))).toEqual(JSON.parse(readFileSync(path, 'utf8')));
    });
  }

  it('builds the same files twice', () => {
    const again = buildVectors();
    for (const [name, value] of Object.entries(files)) expect(formatVectors(again[name])).toBe(formatVectors(value));
  });
});
