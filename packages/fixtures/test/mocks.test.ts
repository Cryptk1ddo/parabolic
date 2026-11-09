import { describe, expect, it } from 'vitest';
import { DEMO_NIGHT_WITHOUT_STAGES, MockCalendarProvider, MockHealthProvider, MemoryRepository, demoNightDetail, demoWorld } from '../src';

const w = demoWorld(Date.UTC(2026, 9, 20, 10), { scenario: 'typical' });
const range = { start: w.day0 - 30 * 86_400_000, end: w.day0 + 3 * 86_400_000 };

describe('mock providers honour the contracts', () => {
  it('health: denied metrics read as empty, never as an error', async () => {
    const p = new MockHealthProvider(w.samples, { grantOnRequest: ['sleep_duration'] });
    const perms = await p.requestPermissions(['sleep_duration', 'hrv_rmssd']);
    expect(perms).toEqual([{ metric: 'sleep_duration', state: 'granted' }, { metric: 'hrv_rmssd', state: 'denied' }]);
    expect((await p.read('sleep_duration', range)).length).toBe(29);
    expect(await p.read('hrv_rmssd', range)).toEqual([]);
  });

  it('health: a night has detail once allowed, and no detail reads as unavailable', async () => {
    const night = { start: w.day0 - 3_600_000, end: w.day0 };
    const detail = demoNightDetail(night, true);
    const p = new MockHealthProvider(w.samples, { nights: [detail] });
    expect(await p.readNightDetail(night)).toEqual({ status: 'unavailable' });
    await p.requestPermissions(['sleep_duration']);
    expect(await p.readNightDetail(night)).toEqual({ status: 'ok', detail });
    expect(await p.readNightDetail({ start: 0, end: 1 })).toEqual({ status: 'unavailable' });
  });

  it('demo: nights carry phases, except the one that shows the missing state', () => {
    const nights = w.samples.filter(s => s.metric === 'sleep_duration').sort((a, b) => a.start - b.start);
    const missing = nights[nights.length - 1 + DEMO_NIGHT_WITHOUT_STAGES];
    expect(missing?.stages).toBeUndefined();
    expect(nights.filter(n => n.stages).length).toBe(nights.length - 1);
    const last = nights[nights.length - 1]!;
    expect(last.cycles).toBeGreaterThan(1);
    expect(demoNightDetail(last, false).segments).toEqual([]);
  });

  it('calendar: nothing before permission, read-only surface', async () => {
    const c = new MockCalendarProvider(w.events);
    expect(await c.events(range, ['demo'])).toEqual([]);
    await c.requestPermission();
    expect((await c.events(range, ['demo'])).length).toBe(w.events.length);
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(c));
    expect(methods.some(m => /create|update|delete|save|write/i.test(m))).toBe(false);
  });

  it('repository returns copies, so callers cannot mutate stored state', async () => {
    const r = new MemoryRepository(w.tasks);
    const t = (await r.get('s1'))!;
    t.title = 'changed';
    expect((await r.get('s1'))!.title).toBe('Build the acquisition engine');
  });
});
