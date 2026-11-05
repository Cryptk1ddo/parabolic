import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fromWall } from '@parabolic/shared';
import type { LinkDay, LinkId, LinkOther, LinkResult } from '@parabolic/scheduler';
import type { ReasonPart } from '../src/state/insights';
import { LINKS_FOOT, LINK_FOOT, COLLECTING_FOOT, linkDayReadout, linkDetail, linkRangeScale, linksDeeper, linksPage, type LinkRow } from '../src/state/insights-links';

const TZ = 'Europe/Rome';
const text = (r: ReasonPart[]) => r.map(p => p.text).join('');
const day = (d: number) => fromWall(2026, 10, d, 0, 0, TZ);

function result(id: LinkId, o: Partial<LinkResult> = {}): LinkResult {
  return { id, verdict: 'looks_real', difference: 38.4, lo: 12.2, hi: 61.3, nWith: 18, nWithout: 12, needed: 8, days: [], others: [], ...o };
}
const slept = (o: Partial<LinkResult> = {}) => result('slept_7h', o);
const tooFew = (id: LinkId, nWith: number, nWithout: number, needed = 8) =>
  result(id, { verdict: 'too_few', difference: null, lo: null, hi: null, nWith, nWithout, needed });
const withDays = (): LinkDay[] => [
  { day: day(20), group: 'with', outcome: 150 }, { day: day(21), group: 'with', outcome: 134 },
  { day: day(22), group: 'without', outcome: 104 }, { day: day(23), group: 'without', outcome: 0 },
];
const other = (factor: LinkOther['factor'], withValue: number, withoutValue: number, differs: boolean, comparable = true): LinkOther => ({ factor, withValue, withoutValue, differs, comparable });

const all: LinkResult[] = [
  slept(),
  result('asleep_before_usual', { verdict: 'cant_tell', difference: 4.2, lo: -6.1, hi: 14.5 }),
  result('meeting_after_18', { verdict: 'looks_real', difference: 24.4, lo: 10, hi: 40, nWith: 9, nWithout: 14 }),
  result('hrv_above_average', { verdict: 'cant_tell', difference: 0.4, lo: -0.9, hi: 1.7, nWith: 11, nWithout: 10 }),
  tooFew('weekend_shift', 3, 1, 6),
];

describe('the links page', () => {
  const page = linksPage(all);

  it('leads with the clearest link', () => {
    expect(page.state).toBe('ready');
    expect(page.lead?.id).toBe('slept_7h');
    expect(page.statement).toBe('You focus 38 min longer after 7 hours of sleep');
    expect(text(page.reason)).toBe("The clearest link so far between your sleep and your work. It goes with it; it doesn't prove sleep caused it.");
    expect(page.reason[1]).toEqual({ text: 'your sleep and your work', strong: true });
  });

  it('puts each link in its section, clearest first', () => {
    expect(page.looksReal.map(r => r.id)).toEqual(['slept_7h', 'meeting_after_18']);
    expect(page.cantTell.map(r => r.id)).toEqual(['asleep_before_usual', 'hrv_above_average']);
    expect(page.tooFew.map(r => r.id)).toEqual(['weekend_shift']);
  });

  it('words a row with its condition, effect, outcome and day counts', () => {
    const r = page.looksReal[0] as LinkRow;
    expect(r.condition).toBe('Slept 7 h or more');
    expect(r.effect).toBe('+38 min');
    expect(r.outcome).toBe('Focused time the next day');
    expect(r.counts).toBe('18 days against 12');
    expect(r.detail).toBe('Focused time the next day · 18 days against 12');
    expect(page.looksReal[1]).toMatchObject({ condition: 'A meeting after 18:00', outcome: 'Later falling asleep that night', effect: '+24 min' });
    expect(page.cantTell.map(r => r.condition)).toEqual(['Asleep before your usual', 'HRV above your average']);
    expect(page.cantTell[1]?.effect).toBe('+0.4 tasks');
    expect(page.cantTell[1]?.outcome).toBe('Tasks done that day');
  });

  it('writes a falling effect with a true minus', () => {
    const p = linksPage([slept({ difference: -9.2, lo: -20, hi: -2 })]);
    expect(p.looksReal[0]?.effect).toBe('−9 min');
    expect(p.statement).toBe('You focus 9 min less after 7 hours of sleep');
  });

  it('never shows a number for a link with too few days', () => {
    const r = page.tooFew[0] as LinkRow;
    expect(r.effect).toBeNull();
    expect(r.range).toBeNull();
    expect(r.need).toBe('4 of 6 weeks needed');
    expect(r.condition).toBe('Weekend shift');
    expect(r.outcome).toBe('Starting on time on Monday');
    const daily = linksPage([tooFew('slept_7h', 5, 9)]).tooFew[0];
    expect(daily?.need).toBe('5 of 8 days needed');
    expect(daily?.counts).toBeNull();
  });

  it('counts a weekend link in weeks, by whichever bar is short', () => {
    expect(linksPage([tooFew('weekend_shift', 2, 2, 6)]).tooFew[0]?.need).toBe('4 of 6 weeks needed');
    expect(linksPage([tooFew('weekend_shift', 5, 1, 6)]).tooFew[0]?.need).toBe('1 of 2 weeks needed on each side');
  });

  it('says nothing clear yet when no link looks real', () => {
    const p = linksPage([slept({ verdict: 'cant_tell', lo: -5, hi: 80 }), tooFew('weekend_shift', 1, 1, 6)]);
    expect(p.state).toBe('ready');
    expect(p.lead).toBeNull();
    expect(p.statement).toBe('Nothing clear yet');
    expect(text(p.reason)).toBe("No link stands out from chance yet. That doesn't mean there isn't one.");
  });

  it('says nothing to report yet, on purpose, when all are too few', () => {
    const p = linksPage([tooFew('slept_7h', 6, 3), tooFew('asleep_before_usual', 0, 0), tooFew('weekend_shift', 3, 1, 6)]);
    expect(p.state).toBe('collecting');
    expect(p.statement).toBe('Nothing to report yet, on purpose');
    expect(text(p.reason)).toBe('A link needs enough days on both sides before it can be told apart from chance.');
    expect(p.reason[1]).toEqual({ text: 'both sides', strong: true });
    expect(p.looksReal).toEqual([]);
    expect(p.collecting[0]).toMatchObject({ id: 'slept_7h', title: 'Slept 7 h or more' });
    expect(p.collecting[0]?.bars).toEqual([
      { label: '7 h or more: 6 of 8 days', have: 6, need: 8 },
      { label: 'Under 7 h: 3 of 8 days', have: 3, need: 8 },
    ]);
    expect(p.collecting[2]?.bars.map(b => b.label)).toEqual(['Weeks in total: 4 of 6', 'Shift weeks: 2 of 2', 'Other weeks: 1 of 2']);
  });

  it('keeps its footnotes plain', () => {
    expect(LINKS_FOOT).toBe("Only from what's already on this phone. Worked out here and never sent anywhere. Nothing here changes your plan.");
    expect(COLLECTING_FOOT).toBe('The list of links is fixed in advance, so the app never hunts through your data for a pattern. Worked out on this phone.');
    expect(LINK_FOOT).toBe("Goes with, doesn't prove. Worked out on this phone and never sent anywhere.");
  });
});

describe('a link with another explanation', () => {
  const LINE = 'More of your long nights fall at the weekend, so that may explain part of this.';
  const confounded = slept({ difference: 50, lo: 30, hi: 70, others: [other('weekends', 33.3, 8.3, true)] });
  const clean = result('hrv_above_average', { difference: 0.8, lo: 0.6, hi: 1.0, nWith: 11, nWithout: 10, others: [other('tasks_planned', 5, 5, false)] });

  it('carries the line on its row in the list', () => {
    const p = linksPage([confounded, clean]);
    expect(p.looksReal.find(r => r.id === 'slept_7h')?.confound).toBe(LINE);
    expect(p.looksReal.find(r => r.id === 'hrv_above_average')?.confound).toBeNull();
  });

  it('leads with the clearest link that has no differing factor', () => {
    const p = linksPage([confounded, clean]);
    // slept_7h is the clearer of the two (its near end is 2 times the smallest effect), but something else may explain it.
    expect(p.lead?.id).toBe('hrv_above_average');
    expect(p.statement).toBe('You finish 0.8 more tasks on days your HRV is above your average');
    expect(text(p.reason)).not.toContain('may explain');
  });

  it('may lead with a confounded link when it is the only one that looks real, and says so in the reason', () => {
    const p = linksPage([confounded, result('hrv_above_average', { verdict: 'cant_tell', difference: 0.1, lo: -0.5, hi: 0.7 })]);
    expect(p.lead?.id).toBe('slept_7h');
    expect(text(p.reason)).toBe(`The clearest link so far between your sleep and your work. It goes with it; it doesn't prove sleep caused it. ${LINE}`);
  });

  it('does not count the meetings factor when it cannot be compared', () => {
    const r = slept({ others: [other('meetings', 0, 0, false, false), other('tasks_planned', 5, 5, false)] });
    const d = linkDetail(r);
    expect(d.others[0]).toEqual({ factor: 'meetings', title: 'Meetings that day', detail: 'No calendar was read for these days', differs: false, label: "Can't compare" });
    expect(d.othersLine).toBeNull();
    expect(linksPage([r]).looksReal[0]?.confound).toBeNull();
  });

  it('never says a link looks real on the Sleep page without the line', () => {
    expect(linksDeeper(linksPage([confounded, clean]))).toEqual({ value: '2 look real', detail: `Slept 7 h or more: ${LINE}` });
    expect(linksDeeper(linksPage([confounded]))).toEqual({ value: '1 looks real', detail: `Slept 7 h or more: ${LINE}` });
    expect(linksDeeper(linksPage([clean]))).toEqual({ value: '1 looks real' });
    expect(linksDeeper(linksPage([tooFew('slept_7h', 2, 3), slept({ verdict: 'cant_tell', difference: 1, lo: -5, hi: 7 })]))).toEqual({ value: 'Nothing clear yet' });
    expect(linksDeeper(linksPage([tooFew('slept_7h', 2, 3)]))).toEqual({ value: 'Collecting' });
  });
});

describe('the range scale', () => {
  it('fits the range, the estimate and no difference in every row', () => {
    for (const [lo, d, hi] of [[12, 38, 61], [-61, -38, -12], [-6, 4, 14], [-0.9, 0.4, 1.7], [0, 0, 0], [500, 520, 540]] as const) {
      const s = linkRangeScale(lo, d, hi);
      for (const v of [lo, d, hi, 0]) { expect(s.place(v)).toBeGreaterThanOrEqual(0); expect(s.place(v)).toBeLessThanOrEqual(1); }
      expect(s.place(lo)).toBeLessThanOrEqual(s.place(hi));
    }
  });
  it('keeps the range and no difference apart when the range sits on one side', () => {
    const s = linkRangeScale(12, 38, 61);
    expect(s.place(12)).toBeGreaterThan(s.place(0));
    expect(s.place(0)).toBeGreaterThan(0);
  });
});

describe('one link', () => {
  const d = linkDetail(slept({ others: [other('meetings', 130, 140, false), other('tasks_planned', 5, 5, false), other('weekends', 33.3, 8.3, true)], days: withDays() }));

  it('states the range on a link page', () => {
    expect(d.statement).toBe('Likely between 12 and 61 min more focus');
  });

  it('gives the best estimate and how sure', () => {
    expect(text(d.reason)).toBe('Your best estimate is 38 min, the day after 7 hours of sleep or more. Fairly sure, from 30 days.');
    expect(d.reason[1]).toEqual({ text: '38 min', strong: true });
  });

  it('says it could be chance when the range crosses no difference', () => {
    const c = linkDetail(slept({ verdict: 'cant_tell', difference: 4, lo: -9, hi: 17 }));
    expect(c.statement).toBe('Likely between −9 and +17 min');
    expect(text(c.reason)).toContain('could be chance');
    expect(text(c.reason)).not.toContain('Fairly sure');
  });

  it('words a falling range', () => {
    expect(linkDetail(slept({ difference: -38, lo: -61, hi: -12 })).statement).toBe('Likely between 12 and 61 min less focus');
  });

  it('compares the two groups on what else was going on', () => {
    expect(d.others).toEqual([
      { factor: 'meetings', title: 'Meetings that day', detail: '2h 10 against 2h 20', differs: false, label: 'Similar' },
      { factor: 'tasks_planned', title: 'Days planned', detail: '5 tasks against 5 tasks', differs: false, label: 'Similar' },
      { factor: 'weekends', title: 'Weekends', detail: '6 of 18 against 1 of 12', differs: true, label: 'Differs' },
    ]);
  });

  it('names another factor when one differs', () => {
    expect(d.othersLine).toBe('More of your long nights fall at the weekend, so that may explain part of this.');
    expect(d.othersParts).toEqual([{ text: 'More of your long nights fall at the weekend, so ' }, { text: 'that may explain part of this', strong: true }, { text: '.' }]);
  });

  it('words the line for the factor that differs', () => {
    const m = linkDetail(slept({ others: [other('meetings', 190, 120, true), other('tasks_planned', 5, 5, false)] }));
    expect(m.othersLine).toBe('More meetings fall on your long nights, so that may explain part of this.');
    const t = linkDetail(slept({ others: [other('tasks_planned', 3, 6, true)] }));
    expect(t.othersLine).toBe('Fewer tasks are planned on your long nights, so that may explain part of this.');
  });

  it('says nothing when nothing differs', () => {
    expect(linkDetail(slept({ others: [other('meetings', 130, 140, false)] })).othersLine).toBeNull();
  });

  it('ignores the factor that defines the link itself', () => {
    const meet = linkDetail(result('meeting_after_18', { others: [other('meetings', 200, 40, true), other('tasks_planned', 5, 5, false), other('weekends', 10, 10, false)] }));
    expect(meet.othersLine).toBeNull();
    expect(meet.others.map(o => o.factor)).toEqual(['tasks_planned', 'weekends']);
    const wk = linkDetail(result('weekend_shift', { others: [other('meetings', 100, 100, false), other('tasks_planned', 5, 5, false), other('weekends', 90, 10, true)] }));
    expect(wk.othersLine).toBeNull();
    expect(wk.others.map(o => o.factor)).toEqual(['meetings', 'tasks_planned']);
  });

  it('holds a day and reads its date, group and outcome', () => {
    const r = slept({ days: withDays() });
    expect(linkDayReadout(r, 0, TZ)).toBe('Tue 20 Oct · 7 h or more · 2h 30');
    expect(linkDayReadout(r, 3, TZ)).toBe('Fri 23 Oct · Under 7 h · 0 min');
    expect(linkDayReadout(result('meeting_after_18', { days: [{ day: day(20), group: 'with', outcome: 340 }] }), 0, TZ)).toBe('Tue 20 Oct · A late meeting · asleep 23:40');
  });

  it('reads a link with too few days without a number', () => {
    const t = linkDetail(tooFew('slept_7h', 5, 9));
    expect(t.statement).toBe('Nothing to report yet');
    expect(text(t.reason)).toBe('This link needs 8 days on each side. It has 5 and 9.');
    expect(t.othersLine).toBeNull();
    expect(t.others).toEqual([]);
  });
});

describe('claims', () => {
  it('never claims a cause', () => {
    const strings: string[] = [LINKS_FOOT, COLLECTING_FOOT, LINK_FOOT];
    const ids: LinkId[] = ['slept_7h', 'asleep_before_usual', 'meeting_after_18', 'hrv_above_average', 'weekend_shift'];
    for (const id of ids) {
      for (const verdict of ['looks_real', 'cant_tell', 'too_few'] as const) {
        for (const sign of [1, -1]) {
          const r = result(id, verdict === 'too_few' ? { verdict, difference: null, lo: null, hi: null } : {
            verdict, difference: 20 * sign, lo: 5 * sign - 10, hi: 40 * sign + 10,
            others: [other('meetings', 190, 120, true), other('tasks_planned', 3, 6, true), other('weekends', 40, 5, true)],
          });
          const p = linksPage([r, slept()]);
          const d = linkDetail(r);
          strings.push(p.statement, text(p.reason), d.statement, text(d.reason), d.othersLine ?? '');
          for (const row of [...p.looksReal, ...p.cantTell, ...p.tooFew]) strings.push(row.condition, row.outcome, row.detail, row.effect ?? '', row.need ?? '');
          for (const c of linksPage([tooFew(id, 1, 1)]).collecting) strings.push(c.title, ...c.bars.map(b => b.label));
        }
      }
    }
    const allowed = /doesn't prove sleep caused it/g;
    for (const s of strings) expect(s.replace(allowed, '')).not.toMatch(/caus/i);
    expect(strings.some(s => allowed.test(s))).toBe(true);
  });
});

describe('routes', () => {
  const require = createRequire(import.meta.url);
  const root = join(__dirname, '..', 'src', 'app');
  const files = (dir: string, base = '.'): string[] =>
    readdirSync(join(dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(dir, e.name), `${base}/${e.name}`) : [`${base}/${e.name}`]));
  const resolve = (path: string) => {
    const { inMemoryContext } = require('expo-router/build/testing-library/context-stubs');
    const { getRoutes } = require('expo-router/build/getRoutes');
    const { getReactNavigationConfig } = require('expo-router/build/getReactNavigationConfig');
    const { getStateFromPath } = require('expo-router/build/fork/getStateFromPath');
    const ctx = inMemoryContext(Object.fromEntries(files(root).filter(f => /\.tsx$/.test(f)).map(f => [f, () => null])));
    const state = getStateFromPath(path, getReactNavigationConfig(getRoutes(ctx), false));
    return state.routes[0];
  };

  it('opens the links page and one link, not the metric page', () => {
    expect(resolve('/insight/links')).toMatchObject({ name: 'insight/links/index' });
    expect(resolve('/insight/links/slept_7h')).toMatchObject({ name: 'insight/links/[id]', params: { id: 'slept_7h' } });
    expect(resolve('/insight/sleep')).toMatchObject({ name: 'insight/[metric]', params: { metric: 'sleep' } });
  });
});
