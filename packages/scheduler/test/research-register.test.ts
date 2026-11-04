import { describe, expect, it } from 'vitest';
import { loadRegister, parseRegister } from './research/register';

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
    expect(entries).toHaveLength(29);
    const unverified = entries.filter(e => !e.verified).length;
    console.info(`Research register: ${unverified} of ${entries.length} entries not yet verified by a person.`);
  });
});
