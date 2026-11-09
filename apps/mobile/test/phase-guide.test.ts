import { describe, expect, it } from 'vitest';
import { PHASE_ESTIMATE_NOTE, PHASE_GUIDE, isGuidePhase } from '../src/state/phase-guide';

describe('phase guide', () => {
  it('gives deep, REM and light a role and three tips each', () => {
    for (const key of ['deep', 'rem', 'light'] as const) {
      const g = PHASE_GUIDE[key];
      expect(g.role.length).toBeGreaterThan(40);
      expect(g.tips).toHaveLength(3);
      for (const t of g.tips) expect(t.length).toBeGreaterThan(10);
    }
  });
  it('stays behavioural: no supplements, doses or medication', () => {
    const all = JSON.stringify(PHASE_GUIDE).toLowerCase() + PHASE_ESTIMATE_NOTE.toLowerCase();
    for (const w of ['supplement', 'melatonin', 'dose', 'mg ', 'medication', 'pill']) expect(all).not.toContain(w);
  });
  it('says phases are estimates and only opens guides for known phases', () => {
    expect(PHASE_ESTIMATE_NOTE).toContain('estimates');
    expect(isGuidePhase('rem')).toBe(true);
    expect(isGuidePhase('awake')).toBe(false);
  });
});
