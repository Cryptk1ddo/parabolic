import { describe, expect, it } from 'vitest';
import { MINUTE, dayDiff, fromWall, minuteOfDay } from '@parabolic/shared';
import { buildWorld, duration, nights } from '../src';

const TZ = 'Europe/Rome';
const sleepOf = (w: ReturnType<typeof buildWorld>) => w.samples.filter(s => s.metric === 'sleep_duration');

describe('scenario world builder', () => {
  it('ends a 7h30 night from 23:30 at 07:00 on the scenario date', () => {
    const w = buildWorld({ date: '2026-10-20', clock: '10:40', nights: [{ asleep: '7h30', onset: '23:30' }] });
    const [night] = sleepOf(w);
    expect(night?.start).toBe(fromWall(2026, 10, 19, 23, 30, TZ));
    expect(night?.end).toBe(fromWall(2026, 10, 20, 7, 0, TZ));
    expect(night?.value).toBe(450);
    expect(w.now).toBe(fromWall(2026, 10, 20, 10, 40, TZ));
  });

  it('starts an after-midnight onset on the scenario date', () => {
    const w = buildWorld({ date: '2026-10-20', clock: '10:40', nights: [{ asleep: '5h', onset: '02:00' }] });
    const [night] = sleepOf(w);
    expect(night?.start).toBe(fromWall(2026, 10, 20, 2, 0, TZ));
    expect(night?.end).toBe(fromWall(2026, 10, 20, 7, 0, TZ));
  });

  it('puts HRV and resting HR on the wake day for a late onset', () => {
    const w = buildWorld({ date: '2026-10-20', clock: '10:40', nights: [{ asleep: '5h', onset: '02:00', hrv: 60, rhr: 55 }] });
    const physio = w.samples.filter(s => s.metric === 'hrv_rmssd' || s.metric === 'resting_hr');
    expect(physio).toHaveLength(2);
    for (const s of physio) expect(dayDiff(w.now, s.end, TZ)).toBe(0);
  });

  it('measures a night across the 25 Oct 2026 clock change in epoch time', () => {
    const w = buildWorld({ date: '2026-10-25', clock: '10:40', nights: [{ asleep: '7h30', onset: '23:30' }] });
    const [night] = sleepOf(w);
    expect(night && night.end - night.start).toBe(450 * MINUTE);
    expect(night && minuteOfDay(night.end, TZ)).toBe(6 * 60);
  });

  it('builds the same world twice', () => {
    const spec = { date: '2026-10-20', clock: '10:40', nights: nights(5, { asleep: '7h30', hrv: 64, rhr: 56 }) };
    expect(buildWorld(spec)).toEqual(buildWorld(spec));
    const asleep = nights(5, { asleep: '7h30' }).map(n => n.asleep);
    expect(new Set(asleep).size).toBeGreaterThan(1);
    expect(nights(5, { asleep: '7h30' })).toEqual(nights(5, { asleep: '7h30' }));
    expect(nights(3, { asleep: '7h30' }, { wobble: false }).map(n => n.asleep)).toEqual(['7h30', '7h30', '7h30']);
  });

  it('reads durations and relative times', () => {
    expect(duration('7h30')).toBe(450);
    expect(duration('5h')).toBe(300);
    expect(duration('45m')).toBe(45);
    const w = buildWorld({ date: '2026-10-20', clock: '10:40', tasks: [{ id: 'a', minutes: 30, demand: 'medium', due: 'D+1 12:00' }] });
    expect(w.tasks[0]?.deadline).toBe(fromWall(2026, 10, 21, 12, 0, TZ));
    expect(w.tasks[0]).toMatchObject({ importance: 50, urgency: 20, kind: 'admin', status: 'todo', estimateMin: 30, baseEstimateMin: 30 });
  });

  it('rejects a malformed time or duration', () => {
    expect(() => duration('seven hours')).toThrow(/seven hours/);
    expect(() => buildWorld({ date: '2026-10-20', clock: '25:99' })).toThrow(/25:99/);
  });
});
