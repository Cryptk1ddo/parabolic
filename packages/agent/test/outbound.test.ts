import { describe, expect, it } from 'vitest';
import { demoWorld } from '@parabolic/fixtures';
import type { EstimateDay, FixedEvent, HealthSample, Milestone, Project, SubjectiveReport } from '@parabolic/shared';
import { buildPrompt, buildRepair, outbound, type GoalBrief } from '../src';

const ZONE = 'Europe/Rome';
const m = (over: Partial<Milestone> = {}): Milestone => ({
  id: 'm1', projectId: 'p1', title: 'Publish the pricing page', doneWhen: 'The page is live', importance: 70,
  status: 'open', createdAt: Date.UTC(2026, 9, 1), ...over,
});
const project: Project = { id: 'p1', name: 'Studio site', goal: 'PROJECT-GOAL-SENTINEL' };
const NOW = Date.UTC(2026, 9, 20, 10, 0);
const base = { milestone: m(), project, now: NOW, timeZone: ZONE, shares: { projectName: false, notes: false } };

describe('outbound', () => {
  it('copies the title and done-when and writes today as a local date', () => {
    expect(outbound(base)).toEqual({ goal: 'Publish the pricing page', doneWhen: 'The page is live', today: '2026-10-20' });
  });

  it('omits optional fields unless ticked and non-empty', () => {
    const b = outbound({ ...base, notesText: 'secret notes' });
    expect(Object.keys(b)).toEqual(['goal', 'doneWhen', 'today']);
    expect('projectName' in b).toBe(false);
    expect('notes' in b).toBe(false);
    const empty = outbound({ ...base, milestone: m({ doneWhen: '  ' }), shares: { projectName: true, notes: true }, notesText: '   ', project: { ...project, name: '' } });
    expect(Object.keys(empty)).toEqual(['goal', 'today']);
    expect(Object.values(empty).every(v => v !== undefined)).toBe(true);
  });

  it('includes the project name and notes only when ticked', () => {
    const b = outbound({ ...base, shares: { projectName: true, notes: true }, notesText: 'Use the new logo' });
    expect(b.projectName).toBe('Studio site');
    expect(b.notes).toBe('Use the new logo');
    expect(outbound({ ...base, shares: { projectName: true, notes: false }, notesText: 'x' }).notes).toBeUndefined();
  });

  it('never sends the project goal', () => {
    const b = outbound({ ...base, shares: { projectName: true, notes: true }, notesText: 'n' });
    expect(JSON.stringify(b)).not.toContain('PROJECT-GOAL-SENTINEL');
  });

  it('gives local dates on both 2026 DST days in Europe/Rome', () => {
    // 29 March: clocks go forward at 02:00 local (01:00 UTC). 25 October: back at 03:00 local (01:00 UTC).
    expect(outbound({ ...base, now: Date.UTC(2026, 2, 29, 0, 30) }).today).toBe('2026-03-29');
    expect(outbound({ ...base, now: Date.UTC(2026, 2, 29, 23, 30) }).today).toBe('2026-03-30');
    expect(outbound({ ...base, now: Date.UTC(2026, 9, 24, 22, 30) }).today).toBe('2026-10-25');
    expect(outbound({ ...base, now: Date.UTC(2026, 9, 25, 22, 59) }).today).toBe('2026-10-25');
    expect(outbound({ ...base, now: Date.UTC(2026, 9, 25, 23, 0) }).today).toBe('2026-10-26');
    expect(outbound({ ...base, milestone: m({ deadline: Date.UTC(2026, 2, 29, 12) }) }).deadline).toBe('2026-03-29');
    expect(outbound({ ...base, milestone: m({ deadline: Date.UTC(2026, 9, 25, 12) }) }).deadline).toBe('2026-10-25');
  });

  it('puts a deadline just before and just after local midnight on different dates', () => {
    const midnight = Date.UTC(2026, 9, 20, 22, 0); // 00:00 on 21 Oct in Rome (CEST, UTC+2)
    expect(outbound({ ...base, milestone: m({ deadline: midnight - 1 }) }).deadline).toBe('2026-10-20');
    expect(outbound({ ...base, milestone: m({ deadline: midnight }) }).deadline).toBe('2026-10-21');
  });

  it('uses the given zone, not the machine zone', () => {
    const t = Date.UTC(2026, 9, 20, 23, 0);
    expect(outbound({ ...base, now: t, timeZone: 'Europe/Rome' }).today).toBe('2026-10-21');
    expect(outbound({ ...base, now: t, timeZone: 'America/New_York' }).today).toBe('2026-10-20');
  });
});

describe('what leaves the phone', () => {
  // A world full of private data with distinctive sentinel values.
  const w = demoWorld(NOW, { timeZone: ZONE });
  const sample: HealthSample = { id: 'HS-ID-77', metric: 'hrv_rmssd', value: 87.654321, unit: 'ms', source: 'health_connect:SENTINEL.SOURCE', start: NOW - 5, end: NOW };
  const report: SubjectiveReport = { id: 'SR-ID-88', recordedAt: NOW, energy: 31337, notes: 'SENTINEL-CHECKIN-NOTE' };
  const event: FixedEvent = { id: 'EV-ID-99', title: 'SENTINEL-MEETING-TITLE', detail: 'SENTINEL-EVENT-DETAIL', start: NOW, end: NOW + 3_600_000, source: 'device_calendar', kind: 'meeting' };
  const day: EstimateDay = { id: '2026-10-19', date: '2026-10-19', day: NOW - 86_400_000, readiness: 4242.5, estimateAt10: 6161.5, plannedCount: 4949 };
  const sentinels = ['87.654321', 'HS-ID-77', 'SENTINEL.SOURCE', '31337', 'SENTINEL-CHECKIN-NOTE', 'SENTINEL-MEETING-TITLE', 'SENTINEL-EVENT-DETAIL', 'EV-ID-99', '4242.5', '6161.5', '4949', 'SR-ID-88'];
  const world = { samples: [...w.samples, sample], reports: [...w.reports, report], events: [...w.events, event], estimateDays: [day] };

  const all = (b: GoalBrief) => {
    const p = buildPrompt(b);
    const r = buildRepair(b, ['tasks[0].kind: must be one of deep']);
    return [JSON.stringify(b), p.system, p.user, r.system, r.user];
  };

  it('contains no health, check-in, calendar or estimate value, by field and by string search', () => {
    expect(world.samples.length).toBeGreaterThan(1);
    const b = outbound({ ...base, shares: { projectName: true, notes: true }, notesText: 'a note' });
    expect(Object.keys(b).sort()).toEqual(['doneWhen', 'goal', 'notes', 'projectName', 'today']);
    for (const text of all(b)) for (const s of sentinels) expect(text).not.toContain(s);
    // Any demo-world event title or id must not appear either.
    for (const e of w.events) for (const text of all(b)) expect(text).not.toContain(e.title);
  });

  it('sends only the brief fields in the user message', () => {
    const b = outbound({ ...base, milestone: m({ deadline: NOW + 5 * 86_400_000 }) });
    expect(Object.keys(JSON.parse(buildPrompt(b).user) as object)).toEqual(['goal', 'doneWhen', 'today', 'deadline']);
  });
});
