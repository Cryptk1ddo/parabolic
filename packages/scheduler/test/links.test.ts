import { describe, expect, it } from 'vitest';
import {
  MINUTE, addDays, atMinuteOfDay, fromWall, startOfDay,
  type FixedEvent, type FocusSession, type HealthSample, type Task, type WorkKind,
} from '@parabolic/shared';
import { LINK_MIN_EFFECT, LINK_OTHER_LIMITS, computeLinks, welchInterval, type LinkId } from '../src';

const ROME = 'Europe/Rome';
const NOW = fromWall(2026, 11, 5, 10, 0, ROME); // Thursday
const TODAY = startOfDay(NOW, ROME);
const dayStart = (d: number) => addDays(TODAY, d, ROME);

let seq = 0;
/** Wall-clock instant `rel` minutes after 18:00 on the evening before day `d` (so 390 is 00:30 on day `d`). */
const onsetAt = (d: number, rel: number) => {
  const total = 18 * 60 + rel;
  return total < 24 * 60 ? atMinuteOfDay(dayStart(d - 1), total, ROME) : atMinuteOfDay(dayStart(d), total - 24 * 60, ROME);
};
/** A night ending on day `d`. */
const night = (d: number, rel = 300, asleep = 450): HealthSample => {
  const start = onsetAt(d, rel);
  return { id: `n${seq++}`, metric: 'sleep_duration', value: asleep, unit: 'min', source: 'fitbit', start, end: start + asleep * MINUTE };
};
const hrv = (d: number, value: number): HealthSample => {
  const t = atMinuteOfDay(dayStart(d), 7 * 60, ROME);
  return { id: `h${seq++}`, metric: 'hrv_rmssd', value, unit: 'ms', source: 'fitbit', start: t, end: t };
};
const task = (id: string, kind: WorkKind = 'deep', extra: Partial<Task> = {}): Task => ({
  id, title: id, projectId: 'p', importance: 50, urgency: 50, estimateMin: 60, baseEstimateMin: 60, demand: 'medium', kind,
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: 0, updatedAt: 0, ...extra,
});
const session = (d: number, activeMin: number, extra: Partial<FocusSession> = {}): FocusSession => {
  const startedAt = atMinuteOfDay(dayStart(d), 10 * 60, ROME);
  return { id: `s${seq++}`, taskId: 't', startedAt, endedAt: startedAt + activeMin * MINUTE, plannedMin: 60, activeMin, interruptions: 0, outcome: 'completed', ...extra };
};
const meeting = (d: number, endHour: number, extra: Partial<FixedEvent> = {}): FixedEvent => ({
  id: `e${seq++}`, title: 'm', start: atMinuteOfDay(dayStart(d), (endHour - 1) * 60, ROME), end: atMinuteOfDay(dayStart(d), endHour * 60, ROME),
  source: 'parabolic', kind: 'meeting', ...extra,
});
const base = { samples: [] as HealthSample[], sessions: [] as FocusSession[], tasks: [task('t')], events: [] as FixedEvent[], now: NOW, timeZone: ROME, calendarKnownFrom: dayStart(-60) as number | null };
const link = (id: LinkId, patch: Partial<typeof base> = {}) => {
  const r = computeLinks({ ...base, ...patch }).find(l => l.id === id);
  if (!r) throw new Error(`no link ${id}`);
  return r;
};

/** `n` days counting back from yesterday, a night on each: long (450 min) on the first `nWith`, short (360 min) on the rest. */
const sleepWorld = (nWith: number, nWithout: number, withOut: (i: number) => number, withoutOut: (i: number) => number) => {
  const samples: HealthSample[] = [], sessions: FocusSession[] = [];
  for (let i = 0; i < nWith + nWithout; i++) {
    const d = -(i + 1);
    const isWith = i < nWith;
    samples.push(night(d, 300, isWith ? 450 : 360));
    sessions.push(session(d, isWith ? withOut(i) : withoutOut(i - nWith)));
  }
  return { samples, sessions };
};

describe('welchInterval', () => {
  it('computes a Welch interval that is the same every run', () => {
    // a = [10, 12, 14, 16]: mean 13, squared deviations 9+1+1+9 = 20, variance 20/3.
    // b = [4, 6, 8, 10]:    mean 7,  same spread, variance 20/3.
    // difference = 13 - 7 = 6.
    // standard error squared = (20/3)/4 + (20/3)/4 = 10/3, so the standard error is sqrt(10/3) = 1.8257419.
    // Welch-Satterthwaite df = (10/3)^2 / ( ((5/3)^2)/3 + ((5/3)^2)/3 ) = (100/9) / (50/27) = 6, a whole number.
    // t(0.95, 6) = 1.943, so the margin is 1.943 * 1.8257419 = 3.5474 and the interval is 6 -/+ 3.5474.
    const r = welchInterval([10, 12, 14, 16], [4, 6, 8, 10]);
    const margin = 1.943 * Math.sqrt(10 / 3);
    expect(r?.difference).toBe(6);
    expect(r?.lo).toBeCloseTo(6 - margin, 10);
    expect(r?.hi).toBeCloseTo(6 + margin, 10);
    expect(r?.lo).toBeCloseTo(2.4526, 4);
    expect(r?.hi).toBeCloseTo(9.5474, 4);
    expect(welchInterval([10, 12, 14, 16], [4, 6, 8, 10])).toEqual(r);
  });
  it('rounds the degrees of freedom down to a whole number', () => {
    // a = [0, 10], b = [0, 2, 4, 6]: variances 50 and 20/3; va = 50/2 = 25, vb = (20/3)/4 = 5/3.
    // df = (25 + 5/3)^2 / (25^2/1 + (5/3)^2/3) = 711.11 / 625.93 = 1.136, down to 1, so t = 6.314.
    // difference = 5 - 3 = 2; standard error = sqrt(26.6667) = 5.16398; margin = 6.314 * 5.16398 = 32.6054.
    const r = welchInterval([0, 10], [0, 2, 4, 6]);
    expect(r?.difference).toBe(2);
    expect(r?.hi).toBeCloseTo(2 + 6.314 * Math.sqrt(80 / 3), 10);
  });
  it('needs two values on each side', () => {
    expect(welchInterval([1], [1, 2, 3])).toBeNull();
    expect(welchInterval([1, 2, 3], [])).toBeNull();
  });
  it('gives zero spread, not NaN, when nothing varies', () => {
    expect(welchInterval([5, 5, 5], [3, 3, 3])).toEqual({ difference: 2, lo: 2, hi: 2 });
  });
});

describe('links', () => {
  it('returns exactly the five links in order', () => {
    const r = computeLinks(base);
    expect(r.map(l => l.id)).toEqual(['slept_7h', 'asleep_before_usual', 'meeting_after_18', 'hrv_above_average', 'weekend_shift']);
    expect(r.every(l => l.verdict === 'too_few' && l.difference === null && l.lo === null && l.hi === null && l.others.length === 0)).toBe(true);
    expect(r.map(l => l.needed)).toEqual([8, 8, 8, 8, 6]);
  });

  it('says too few under 8 days on either side', () => {
    const w = sleepWorld(8, 7, i => 100 + (i % 3), i => 60 + (i % 3));
    const r = link('slept_7h', w);
    expect(r).toMatchObject({ verdict: 'too_few', nWith: 8, nWithout: 7, needed: 8, difference: null, lo: null, hi: null });
    expect(link('slept_7h', sleepWorld(8, 8, i => 100 + (i % 3), i => 60 + (i % 3))).verdict).not.toBe('too_few');
  });

  it('looks real only when the range clears zero and the effect is big enough', () => {
    const r = link('slept_7h', sleepWorld(10, 10, i => 100 + (i % 3), i => 60 + (i % 3)));
    expect(r.verdict).toBe('looks_real');
    expect(r.difference).toBeCloseTo(40, 10);
    expect(r.lo).toBeGreaterThan(0);
    expect(r.hi).toBeGreaterThan(r.lo ?? 0);
    expect(r).toMatchObject({ nWith: 10, nWithout: 10 });
    expect(r.days).toHaveLength(20);
  });

  it('cannot tell when the range crosses zero', () => {
    const noisy = [20, 80, 50, 110, 5, 95, 40, 60, 30, 70];
    const r = link('slept_7h', sleepWorld(10, 10, i => noisy[i] ?? 0, i => noisy[(i + 3) % 10] ?? 0));
    expect(r.verdict).toBe('cant_tell');
    expect(r.lo).toBeLessThan(0);
    expect(r.hi).toBeGreaterThan(0);
    expect(r.others).toHaveLength(3);
  });

  it('cannot tell from a small effect, even with a narrow range', () => {
    const r = link('slept_7h', sleepWorld(10, 10, i => 70 + (i % 2), i => 60 + (i % 2)));
    expect(r.difference).toBeCloseTo(10, 10);
    expect(r.lo).toBeGreaterThan(0);
    expect(r.difference).toBeLessThan(LINK_MIN_EFFECT.slept_7h);
    expect(r.verdict).toBe('cant_tell');
  });

  it('survives every day having the same value', () => {
    const same = link('slept_7h', sleepWorld(9, 9, () => 60, () => 60));
    expect(same.verdict).toBe('cant_tell');
    expect(same).toMatchObject({ difference: 0, lo: 0, hi: 0 });
    const apart = link('slept_7h', sleepWorld(9, 9, () => 100, () => 60));
    expect(apart.verdict).toBe('cant_tell'); // no spread to judge by, however big the gap
    expect(apart.difference).toBe(40);
    expect([apart.lo, apart.hi].every(Number.isFinite)).toBe(true);
  });

  it('flags weekends when the groups differ', () => {
    const weekend = (d: number) => [0, 6].includes(toDow(d));
    const wkEnds = Array.from({ length: 40 }, (_, i) => -(i + 1)).filter(weekend);
    const wkDays = Array.from({ length: 40 }, (_, i) => -(i + 1)).filter(d => !weekend(d));
    const withDays = [...wkEnds.slice(0, 6), ...wkDays.slice(0, 12)];
    const withoutDays = [...wkEnds.slice(6, 7), ...wkDays.slice(12, 23)];
    const samples = [...withDays.map(d => night(d, 300, 450)), ...withoutDays.map(d => night(d, 300, 360))];
    const sessions = [...withDays, ...withoutDays].map((d, i) => session(d, 60 + (i % 5)));
    const r = link('slept_7h', { samples, sessions });
    expect(r).toMatchObject({ nWith: 18, nWithout: 12 });
    const weekends = r.others.find(o => o.factor === 'weekends');
    expect(weekends?.withValue).toBeCloseTo(100 / 3, 6);
    expect(weekends?.withoutValue).toBeCloseTo(100 / 12, 6);
    expect(weekends?.differs).toBe(true);
    expect(r.others.find(o => o.factor === 'meetings')?.differs).toBe(false);
    expect(LINK_OTHER_LIMITS.weekends).toBe(20);
  });

  it('names meetings when they differ between the groups', () => {
    const w = sleepWorld(10, 10, i => 100 + (i % 3), i => 60 + (i % 3));
    const events = Array.from({ length: 10 }, (_, i) => meeting(-(i + 1), 12, { start: atMinuteOfDay(dayStart(-(i + 1)), 9 * 60, ROME) })); // 3 h on long-sleep days
    const m = link('slept_7h', { ...w, events }).others.find(o => o.factor === 'meetings');
    expect(m).toMatchObject({ withValue: 180, withoutValue: 0, differs: true });
  });

  /** One Monday of planned work per week, newest first; `shifted[k]` says whether week k had a late weekend. */
  const weekWorld = (shifted: boolean[]) => {
    const samples: HealthSample[] = [], sessions: FocusSession[] = [];
    const mondays = Array.from({ length: 60 }, (_, i) => -(i + 1)).filter(d => toDow(d) === 1).slice(0, shifted.length);
    mondays.forEach((m, k) => {
      const late = shifted[k] ?? false;
      for (const d of [m - 6, m - 5, m - 4, m - 3]) samples.push(night(d, 300)); // Mon-Thu nights at 23:00
      for (const d of [m - 2, m - 1]) samples.push(night(d, late ? 400 : 300)); // Fri-Sat nights, 100 min later in a shifted week
      const start = atMinuteOfDay(dayStart(m), 10 * 60, ROME);
      sessions.push({ ...session(m, 50), startedAt: start, plannedStart: start - ((late ? 20 : 2) + (k % 3)) * MINUTE });
    });
    return { samples, sessions };
  };

  it('puts weeks with a late weekend in the shift group and measures Monday lateness', () => {
    const r = link('weekend_shift', weekWorld([true, false, true, false, true]));
    expect(r.days.filter(x => x.group === 'with').map(x => x.outcome)).toEqual([21, 22, 20]);
    expect(r.days.filter(x => x.group === 'without').map(x => x.outcome)).toEqual([2, 3]);
    expect(r.days.every(x => toDow(Math.round((x.day - TODAY) / 86_400_000)) === 1)).toBe(true);
  });

  it('says too few for the weekend link under 6 weeks in total', () => {
    const r = link('weekend_shift', weekWorld([true, false, true, false, true]));
    expect(r).toMatchObject({ verdict: 'too_few', nWith: 3, nWithout: 2, needed: 6, difference: null, lo: null, hi: null });
  });

  it('says too few for the weekend link when one side has a single week', () => {
    const r = link('weekend_shift', weekWorld([true, false, false, false, false, false]));
    expect(r).toMatchObject({ verdict: 'too_few', nWith: 1, nWithout: 5, needed: 6, difference: null });
  });

  it('reaches a verdict for the weekend link with 6 weeks and 3 on each side', () => {
    const r = link('weekend_shift', weekWorld([true, false, true, false, true, false]));
    expect(r).toMatchObject({ nWith: 3, nWithout: 3, needed: 6 });
    expect(r.verdict).toBe('looks_real'); // late weeks start about 18 minutes later, with a narrow range
    expect(r.difference).toBeGreaterThan(LINK_MIN_EFFECT.weekend_shift);
    expect(r.lo).toBeGreaterThan(0);
    expect(r.others).toHaveLength(3);
  });

  it('leaves out days with a missing reading, without treating them as low', () => {
    const w = sleepWorld(10, 10, i => 100 + (i % 3), i => 60 + (i % 3));
    const missing = new Set([-2, -5, -13]); // no night at all
    const samples = w.samples.filter(s => !missing.has(Math.round((startOfDay(s.end, ROME) - TODAY) / 86_400_000)));
    samples.push(night(-30, 300, 30)); // 30 minutes of "sleep" is a glitch, not a short night
    const sessions = [...w.sessions, session(-30, 5)];
    const r = link('slept_7h', { samples, sessions });
    expect(r.nWith + r.nWithout).toBe(17);
    expect(r.days.some(x => x.day === dayStart(-2) || x.day === dayStart(-5) || x.day === dayStart(-13) || x.day === dayStart(-30))).toBe(false);
  });

  it('counts a day with no sessions as zero focus, but only for someone who has sessions', () => {
    const w = sleepWorld(9, 9, i => 100 + (i % 3), i => 60 + (i % 3));
    const quiet = { samples: [...w.samples, night(-25, 300, 450)], sessions: w.sessions };
    const r = link('slept_7h', quiet);
    expect(r.days.find(x => x.day === dayStart(-25))).toEqual({ day: dayStart(-25), group: 'with', outcome: 0 });
    expect(link('slept_7h', { samples: quiet.samples, sessions: [] })).toMatchObject({ verdict: 'too_few', nWith: 0, nWithout: 0 });
    expect(link('slept_7h', { ...quiet, sessions: [...w.sessions, session(-25, 90, { id: 'seed-session' })] }).days.find(x => x.day === dayStart(-25))?.outcome).toBe(0);
  });

  it('leaves out today, since it is not finished', () => {
    const w = sleepWorld(9, 9, i => 100 + (i % 3), i => 60 + (i % 3));
    const r = link('slept_7h', { samples: [...w.samples, night(0, 300, 450)], sessions: [...w.sessions, session(0, 30)] });
    expect(r.days.some(x => x.day === TODAY)).toBe(false);
    expect(r.nWith).toBe(9);
  });

  it('compares asleep-before-usual with deep work overrun, leaving out days with no deep work', () => {
    const samples: HealthSample[] = [], sessions: FocusSession[] = [];
    for (let i = 0; i < 20; i++) {
      const d = -(i + 1), early = i % 2 === 0;
      samples.push(night(d, early ? 240 + (i % 3) : 330 + (i % 3)));
      if (i !== 7) sessions.push(session(d, early ? 55 + (i % 3) : 80 + (i % 3))); // planned 60
    }
    sessions.push(session(-1, 500, { taskId: 'admin' })); // not deep work, never counted
    const r = link('asleep_before_usual', { samples, sessions, tasks: [task('t'), task('admin', 'admin')] });
    expect(r.nWith + r.nWithout).toBe(19);
    expect(r.days.some(x => x.day === dayStart(-8))).toBe(false);
    expect(r.verdict).toBe('looks_real');
    expect(r.difference).toBeLessThan(0); // earlier nights overran less
  });

  it('puts the next day in the right place across the clock change', () => {
    // Clocks went back on Sunday 25 Oct 2026 (a 25-hour day). A late meeting on Saturday 24 Oct goes with the night that
    // ends on Sunday: asleep at 03:30 by the wall clock, which is 570 minutes after 18:00, not 630 elapsed.
    const dOff = -Math.round((startOfDay(NOW, ROME) - startOfDay(fromWall(2026, 10, 24, 12, 0, ROME), ROME)) / 86_400_000);
    expect(dOff).toBeLessThan(0);
    const samples: HealthSample[] = [], events: FixedEvent[] = [];
    for (let i = 0; i < 18; i++) {
      const d = -(i + 1); // the day the meeting is on; the night ends on d + 1
      const late = i % 2 === 0;
      if (late) events.push(meeting(d, 19));
      if (d === dOff) samples.push(night(d + 1, 570, 450));
      else samples.push(night(d + 1, late ? 360 + (i % 3) : 300 + (i % 3), 450));
    }
    const r = link('meeting_after_18', { samples, events });
    const day = r.days.find(x => x.day === fromWall(2026, 10, 24, 0, 0, ROME));
    expect(day).toBeDefined();
    expect(day?.outcome).toBe(570);
    expect(day?.group).toBe((-dOff - 1) % 2 === 0 ? 'with' : 'without');
    expect(startOfDay(fromWall(2026, 10, 25, 12, 0, ROME), ROME) - startOfDay(fromWall(2026, 10, 24, 12, 0, ROME), ROME)).toBe(24 * 60 * MINUTE);
    expect(startOfDay(fromWall(2026, 10, 26, 12, 0, ROME), ROME) - startOfDay(fromWall(2026, 10, 25, 12, 0, ROME), ROME)).toBe(25 * 60 * MINUTE);
  });

  it('ignores all-day and non-meeting events for the late-meeting link', () => {
    const samples = Array.from({ length: 12 }, (_, i) => night(-(i + 1) + 1, 300 + (i % 3)));
    const events = [meeting(-1, 19, { allDay: true }), meeting(-2, 19, { kind: 'personal' }), meeting(-3, 17)];
    const r = link('meeting_after_18', { samples, events });
    expect(r.nWith).toBe(0);
    expect(r.nWithout).toBe(12);
  });

  it('compares HRV above the personal average with tasks done, from the person\'s own baseline', () => {
    const samples: HealthSample[] = [];
    const tasks: Task[] = [task('t')];
    for (let i = 0; i < 24; i++) {
      const d = -(i + 1), high = i % 2 === 0;
      samples.push(night(d, 300));
      samples.push(hrv(d, (high ? 53 : 43) + (i % 3)));
      const n = high ? 4 + (i % 2) : 1 + ((i >> 1) % 2);
      for (let k = 0; k < n; k++) tasks.push(task(`d${i}-${k}`, 'admin', { status: 'done', completedAt: atMinuteOfDay(dayStart(d), (9 + k) * 60, ROME) }));
    }
    samples.push(hrv(0, 58)); // this morning is above average but the day is not finished
    const r = link('hrv_above_average', { samples, tasks });
    expect(r.nWith).toBe(12);
    expect(r.nWithout).toBe(12);
    expect(r.days.some(x => x.day === TODAY)).toBe(false);
    expect(r.verdict).toBe('looks_real');
    expect(r.difference).toBeGreaterThan(LINK_MIN_EFFECT.hrv_above_average);
    expect(link('hrv_above_average', { samples: samples.slice(0, 6), tasks })).toMatchObject({ verdict: 'too_few', nWith: 0, nWithout: 0 }); // no baseline yet: unknown, not low
  });

  describe('the late meeting link and what the calendar covers', () => {
    /** Alternating days from yesterday back: a meeting ending 19:00 on D and a later night ending D + 1, or no meeting and an earlier night. */
    const meetWorld = (days: number) => {
      const samples: HealthSample[] = [], events: FixedEvent[] = [];
      for (let i = 0; i < days; i++) {
        const d = -(i + 2), late = i % 2 === 0;
        if (late) events.push(meeting(d, 19));
        samples.push(night(d + 1, (late ? 420 : 330) + (i % 3) * 5));
      }
      return { samples, events };
    };

    it('finds a later falling asleep after a late meeting', () => {
      const r = link('meeting_after_18', meetWorld(24));
      expect(r.nWith).toBe(12);
      expect(r.nWithout).toBe(12);
      expect(r.verdict).toBe('looks_real');
      expect(r.difference).toBeGreaterThan(LINK_MIN_EFFECT.meeting_after_18);
    });

    it('leaves out days before the calendar was read', () => {
      // Days -2 to -13 are known, so 6 with and 6 without; the earlier ones may have had meetings nobody could see.
      const r = link('meeting_after_18', { ...meetWorld(24), calendarKnownFrom: dayStart(-13) });
      expect(r.nWith).toBe(6);
      expect(r.nWithout).toBe(6);
      expect(r.verdict).toBe('too_few');
      expect(link('meeting_after_18', { ...meetWorld(24), calendarKnownFrom: dayStart(-13) }).days.every(x => x.day >= dayStart(-13))).toBe(true);
    });

    it('leaves out every day when no calendar is connected', () => {
      const r = link('meeting_after_18', { ...meetWorld(24), calendarKnownFrom: null });
      expect(r).toMatchObject({ verdict: 'too_few', nWith: 0, nWithout: 0 });
    });

    it('does not count a day Parabolic merely has its own events for as known', () => {
      const own = meetWorld(24).events.map(e => ({ ...e, source: 'parabolic' as const }));
      expect(link('meeting_after_18', { samples: meetWorld(24).samples, events: own, calendarKnownFrom: null })).toMatchObject({ nWith: 0, nWithout: 0 });
    });

    it('says the meetings factor cannot be compared without a calendar, and compares it with one', () => {
      const w = sleepWorld(10, 10, i => 100 + (i % 3), i => 60 + (i % 3));
      const events = Array.from({ length: 10 }, (_, i) => meeting(-(i + 1), 12, { start: atMinuteOfDay(dayStart(-(i + 1)), 9 * 60, ROME) }));
      const without = link('slept_7h', { ...w, events, calendarKnownFrom: null }).others.find(o => o.factor === 'meetings');
      expect(without).toMatchObject({ comparable: false, differs: false });
      const withCal = link('slept_7h', { ...w, events }).others.find(o => o.factor === 'meetings');
      expect(withCal).toMatchObject({ comparable: true, differs: true });
      expect(link('slept_7h', { ...w, events }).others.filter(o => o.factor !== 'meetings').every(o => o.comparable)).toBe(true);
    });

    it('leaves out a late meeting today', () => {
      const w = meetWorld(24);
      expect(link('meeting_after_18', { ...w, events: [...w.events, meeting(0, 19)] })).toEqual(link('meeting_after_18', w));
    });
  });

  describe('the weekend link when today is a Monday', () => {
    const MON = fromWall(2026, 11, 9, 10, 0, ROME);
    const monToday = startOfDay(MON, ROME);
    const ds = (d: number) => addDays(monToday, d, ROME);
    const nightOn = (d: number, rel: number): HealthSample => {
      const total = 18 * 60 + rel;
      const start = total < 24 * 60 ? atMinuteOfDay(ds(d - 1), total, ROME) : atMinuteOfDay(ds(d), total - 24 * 60, ROME);
      return { id: `m${seq++}`, metric: 'sleep_duration', value: 450, unit: 'min', source: 'fitbit', start, end: start + 450 * MINUTE };
    };
    const week = (m: number, late: boolean, k: number) => {
      const samples = [m - 6, m - 5, m - 4, m - 3].map(d => nightOn(d, 300)).concat([m - 2, m - 1].map(d => nightOn(d, late ? 400 : 300)));
      const start = atMinuteOfDay(ds(m), 10 * 60, ROME);
      const sessionOn: FocusSession = { ...session(0, 50), startedAt: start, plannedStart: start - ((late ? 20 : 2) + (k % 3)) * MINUTE };
      return { samples, session: sessionOn };
    };
    const world = () => {
      const samples: HealthSample[] = [], sessions: FocusSession[] = [];
      for (let k = 1; k <= 8; k++) { const w = week(-7 * k, k % 2 === 0, k); samples.push(...w.samples); sessions.push(w.session); }
      return { samples, sessions };
    };

    it('does not count this Monday, which is not finished', () => {
      const w = world();
      const today = week(0, true, 9);
      const without = computeLinks({ ...base, now: MON, ...w }).find(l => l.id === 'weekend_shift')!;
      const withToday = computeLinks({ ...base, now: MON, samples: [...w.samples, ...today.samples.filter(x => x.end <= MON)], sessions: [...w.sessions, today.session] }).find(l => l.id === 'weekend_shift')!;
      expect(without.nWith + without.nWithout).toBe(8);
      expect(withToday.nWith + withToday.nWithout).toBe(8);
      expect(withToday.days.some(x => x.day === monToday)).toBe(false);
    });
  });

  it('gives the same answer for the same input', () => {
    const w = sleepWorld(10, 10, i => 100 + (i % 3), i => 60 + (i % 3));
    expect(computeLinks({ ...base, ...w })).toEqual(computeLinks({ ...base, ...w }));
  });
});

function toDow(d: number): number {
  return new Date(Date.UTC(2026, 10, 5 + d)).getUTCDay();
}
