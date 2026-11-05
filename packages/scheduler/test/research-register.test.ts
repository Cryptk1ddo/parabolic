import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { REPO_ROOT, TAGGED_SOURCES, findTags, loadRegister, parseRegister } from './research/register';

const entry = (id: string, extra: Record<string, string> = {}, omit: string[] = []) => {
  const fields: Record<string, string> = {
    Tier: 'research',
    Claim: 'Small changes are noise.',
    Sets: 'SWC_FACTOR = 0.5',
    Source: 'Buchheit 2014',
    'How we apply it': 'Band around the baseline.',
    Verified: 'no',
    ...extra,
  };
  const lines = Object.entries(fields).filter(([k]) => !omit.includes(k)).map(([k, v]) => `- ${k}: ${v}`);
  return [`## ${id}`, ...lines, ''].join('\n');
};

describe('research register parser', () => {
  it('reads an entry with its tier and fields', () => {
    const { entries, errors } = parseRegister([{ name: 'hrv.md', text: `# HRV\n\n${entry('hrv.swc')}` }]);
    expect(errors).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: 'hrv.swc', file: 'hrv.md', tier: 'research', verified: false });
    expect(entries[0]?.fields.Sets).toBe('SWC_FACTOR = 0.5');
  });

  it('reports an id used in two files', () => {
    const { errors } = parseRegister([
      { name: 'a.md', text: entry('hrv.swc') },
      { name: 'b.md', text: entry('hrv.swc') },
    ]);
    expect(errors.some(e => e.includes('hrv.swc') && e.includes('a.md') && e.includes('b.md'))).toBe(true);
  });

  it('reports a missing required field', () => {
    const { errors } = parseRegister([{ name: 'a.md', text: entry('hrv.swc', {}, ['How we apply it']) }]);
    expect(errors.some(e => e.includes('hrv.swc') && e.includes('How we apply it'))).toBe(true);
  });

  it('requires a mainstream view for a hypothesis', () => {
    const hyp = (extra: Record<string, string>) => parseRegister([{ name: 'peat.md', text: entry('peat.warmth', { Tier: 'hypothesis', ...extra }) }]).errors;
    expect(hyp({}).some(e => e.includes('peat.warmth') && e.includes('Mainstream view'))).toBe(true);
    expect(hyp({ 'Mainstream view': 'nope.x' }).some(e => e.includes('nope.x'))).toBe(true);
    expect(hyp({ 'Mainstream view': 'none' })).toEqual([]);
  });

  it('rejects a malformed id or tier', () => {
    expect(parseRegister([{ name: 'a.md', text: entry('HRV swc') }]).errors.some(e => e.includes('HRV swc'))).toBe(true);
    expect(parseRegister([{ name: 'a.md', text: entry('hrv.swc', { Tier: 'maybe' }) }]).errors.some(e => e.includes('maybe'))).toBe(true);
  });
});

describe('research register in this repository', () => {
  it('keeps the research register valid', () => {
    const { entries, errors } = loadRegister();
    expect(errors).toEqual([]);
    expect(entries).toHaveLength(33);
    const unverified = entries.filter(e => !e.verified).length;
    console.info(`Research register: ${unverified} of ${entries.length} entries not yet verified by a person.`);
  });
});

describe('research tags on constants', () => {
  it('finds a tag on the same line', () => {
    expect(findTags('export const A = 1; // research: hrv.swc')).toEqual([{ constant: 'A', line: 1, ids: ['hrv.swc'] }]);
  });

  it('finds a tag in the JSDoc block above', () => {
    const src = ['/**', ' * Sleep inertia depth. research: circ.inertia', ' */', 'export const B = 2;'].join('\n');
    expect(findTags(src)).toEqual([{ constant: 'B', line: 4, ids: ['circ.inertia'] }]);
  });

  it('reads several ids', () => {
    expect(findTags('// research: a.b, c.d\nexport const C = 3;')[0]?.ids).toEqual(['a.b', 'c.d']);
  });

  it('reports an untagged constant', () => {
    expect(findTags('// research: a.b\n\nexport const D = 4;')).toEqual([{ constant: 'D', line: 3, ids: [] }]);
  });

  it('does not inherit a tag across code ending in a block comment', () => {
    const src = ['/** Other constant. research: z.z */', 'export const Z = 1;', 'const q = 1; /* tmp */', 'export const A = 2;'].join('\n');
    expect(findTags(src).find(t => t.constant === 'A')?.ids).toEqual([]);
  });

  it('ignores lower-case and non-exported constants', () => {
    expect(findTags('export const helper = 1;\nconst CIRCADIAN = [];')).toEqual([]);
  });

  it('tags every capacity constant with a known register entry', () => {
    const known = new Set(loadRegister().entries.map(e => e.id));
    const problems: string[] = [];
    expect(TAGGED_SOURCES).toContain('packages/scheduler/src/capacity.ts');
    for (const file of TAGGED_SOURCES) {
      for (const t of findTags(readFileSync(REPO_ROOT + file, 'utf8'))) {
        if (!t.ids.length) problems.push(`${file}:${t.line} ${t.constant} has no research tag`);
        for (const id of t.ids) if (!known.has(id)) problems.push(`${file}:${t.line} ${t.constant} names unknown entry ${id}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
