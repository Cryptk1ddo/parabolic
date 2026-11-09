import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './research/register';

const DIR = 'packages/scheduler/src/signals';
const files = (() => {
  try { return readdirSync(REPO_ROOT + DIR).filter(f => f.endsWith('.ts')); } catch { return []; }
})();

describe('calibration module boundary', () => {
  it('imports only shared and the hypotheses types, and does no I/O', () => {
    const src = readFileSync(`${REPO_ROOT}packages/scheduler/src/calibration.ts`, 'utf8');
    for (const [, spec] of src.matchAll(/from\s+'([^']+)'/g)) {
      expect(spec === '@parabolic/shared' || spec === './signals/hypotheses', `imports ${spec}`).toBe(true);
    }
    expect(src).not.toMatch(/Date\.now|Math\.random|new Date\(\)|require\(|import\(/);
  });
});

describe('signals module boundary', () => {
  it('imports nothing that performs I/O', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(`${REPO_ROOT}${DIR}/${f}`, 'utf8');
      for (const [, spec] of src.matchAll(/from\s+'([^']+)'/g)) {
        expect(spec === '@parabolic/shared' || spec!.startsWith('./') || spec!.startsWith('../'), `${f} imports ${spec}`).toBe(true);
      }
      expect(src, f).not.toMatch(/Date\.now|Math\.random|new Date\(\)|require\(|import\(/);
    }
  });
});
