import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FixedEvent, type Task } from '@parabolic/shared';
import { delegability, morningBrief, suggestions } from '../src/state/delegate';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 9, 0, TZ);
const task = (id: string, title: string, extra: Partial<Task> = {}): Task => ({
  id, title, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW, updatedAt: NOW, ...extra,
});
const event = (id: string, title: string, start: number): FixedEvent => ({ id, title, start, end: start + 60 * MINUTE, source: 'parabolic', kind: 'meeting' } as FixedEvent);

describe('delegability', () => {
  it('keeps in-person and finished work with the user', () => {
    expect(delegability(task('a', 'Gym: upper body', { kind: 'physical' })).level).toBe('no');
    expect(delegability(task('b', 'Write the report', { status: 'done' })).level).toBe('no');
  });

  it('asks for confirmation before anything is sent, booked or paid', () => {
    expect(delegability(task('a', 'Book flight tickets', { kind: 'admin' })).level).toBe('confirm');
    expect(delegability(task('b', 'Send Kova proposal revisions', { kind: 'comms' })).level).toBe('confirm');
  });

  it('lets an assistant draft what needs the user\'s voice, and do routine writing and admin', () => {
    expect(delegability(task('a', 'Reply to Marco', { kind: 'comms' })).level).toBe('draft');
    expect(delegability(task('b', 'Draft quarterly report', { kind: 'creative' })).level).toBe('full');
    expect(delegability(task('c', 'Update timesheet', { kind: 'admin' })).level).toBe('full');
  });

  it('leaves thinking work with the user', () => {
    expect(delegability(task('a', 'Decide the pricing strategy', { kind: 'deep' })).level).toBe('no');
  });
});

describe('suggestions', () => {
  it('lists only delegable open tasks, most important and urgent first', () => {
    const tasks = [task('a', 'Update timesheet', { kind: 'admin', importance: 30, urgency: 30 }), task('b', 'Draft the plan', { importance: 90, urgency: 80 }), task('c', 'Think hard', { importance: 99, urgency: 99 })];
    expect(suggestions(tasks).map(x => x.task.id)).toEqual(['b', 'a']);
  });
});

describe('morning brief', () => {
  it('leads with the top task and its reason, then what is due, the next event and what could be handed off', () => {
    const lines = morningBrief({
      now: NOW, tz: TZ,
      tasks: [task('a', 'Invoice Halden', { kind: 'admin', deadline: NOW + 3 * 60 * MINUTE })],
      events: [event('e', 'Design review', NOW + 5 * 60 * MINUTE)],
      top: { title: 'Reply to Marco', reason: 'A 65 min opening fits it.' },
    });
    expect(lines.map(l => l.tag)).toEqual(['Reply to Marco', 'Due today', 'Design review', 'Could be handed off']);
    expect(lines[2]!.text).toBe('starts at 14:00.');
  });

  it('is empty when there is nothing to say', () => {
    expect(morningBrief({ now: NOW, tz: TZ, tasks: [], events: [] })).toEqual([]);
  });
});
