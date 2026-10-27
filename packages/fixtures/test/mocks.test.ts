import { describe, expect, it } from 'vitest';
import { MockCalendarProvider, MockHealthProvider, MemoryRepository, demoWorld } from '../src';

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
