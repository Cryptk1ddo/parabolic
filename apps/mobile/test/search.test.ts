import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FixedEvent, type Project, type Task } from '@parabolic/shared';
import { searchAll } from '../src/state/search';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 10, 0, TZ);
const projects: Project[] = [{ id: 'studio', name: 'DFRNT Studio', goal: '' }];
const task = (id: string, title: string, extra: Partial<Task> = {}): Task => ({
  id, title, projectId: 'studio', importance: 50, urgency: 50, estimateMin: 20, baseEstimateMin: 20, demand: 'low', kind: 'admin',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW, updatedAt: NOW, ...extra,
});
const event = (id: string, title: string, h: number): FixedEvent => ({ id, title, start: fromWall(2026, 10, 22, h, 0, TZ), end: fromWall(2026, 10, 22, h + 1, 30, TZ), kind: 'meeting', source: 'device_calendar' });
const data = {
  tasks: [task('1', 'Update timesheet'), task('2', 'Buy a gift', { status: 'archived' }), task('3', 'Order protein')],
  projects, events: [event('e1', 'Timeboxing workshop', 10)], now: NOW, tz: TZ,
  settings: { workdayStart: 510, workdayEnd: 1320, minWindowMin: 10, timeZone: TZ },
};

describe('searchAll', () => {
  it('returns nothing for an empty query', () => {
    expect(searchAll('  ', 'all', data)).toEqual([]);
  });

  it('groups results across tasks, calendar, screens, settings and actions, in that order', () => {
    const hits = searchAll('tim', 'all', data);
    expect([...new Set(hits.map(h => h.group))]).toEqual(['tasks', 'events', 'screens', 'settings', 'actions']);
    expect(hits.find(h => h.group === 'screens')!.title).toBe('Timeline');
    expect(hits.filter(h => h.group === 'settings')[0]!.title).toBe('Time zone');
  });

  it('records the matched span and ranks prefixes first', () => {
    const hits = searchAll('time', 'all', data);
    const tasks = hits.filter(h => h.group === 'tasks');
    expect(tasks[0]!.match).toEqual([7, 11]);
    const screens = hits.filter(h => h.group === 'screens');
    expect(screens[0]!.match).toEqual([0, 4]);
  });

  it('skips archived tasks and matches a task by its project name', () => {
    expect(searchAll('gift', 'all', data).some(h => h.group === 'tasks')).toBe(false);
    expect(searchAll('dfrnt', 'tasks', data).map(h => h.id)).toEqual(['t:3', 't:1']); // equal rank: alphabetical
  });

  it('finds settings by keyword and shows the current value', () => {
    const hits = searchAll('morning', 'settings', data);
    expect(hits[0]).toMatchObject({ title: 'Day starts', trailing: '08:30', match: null });
  });

  it('limits to one scope and only offers the add action under All', () => {
    expect(searchAll('tim', 'settings', data).every(h => h.group === 'settings')).toBe(true);
    expect(searchAll('tim', 'events', data).some(h => h.group === 'actions')).toBe(false);
    expect(searchAll('x', 'all', data).some(h => h.group === 'actions')).toBe(false);
  });

  it('describes a calendar event with its day and time and jumps to that day', () => {
    const e = searchAll('workshop', 'events', data)[0]!;
    expect(e.subtitle).toBe('Thu 22 · 10:00 – 11:30');
    expect(e.target).toEqual({ kind: 'day', day: data.events[0]!.start });
  });

  it('caps each group', () => {
    const many = Array.from({ length: 12 }, (_, i) => task(`m${i}`, `Memo ${i}`));
    expect(searchAll('memo', 'tasks', { ...data, tasks: many }).length).toBe(5);
    expect(MINUTE).toBeGreaterThan(0);
  });
});
