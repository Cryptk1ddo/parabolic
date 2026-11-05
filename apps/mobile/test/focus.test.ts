import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FixedEvent } from '@parabolic/shared';
import { clock, defaultLength, dialLine, dragToMinutes, eventTurns, faceMinutes, nextEvent, snapPoints, turnsAt } from '../src/state/focus';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 8, 40, TZ);
const ev = (title: string, start: number, extra: Partial<FixedEvent> = {}): FixedEvent => ({
  id: title, title, start, end: start + 15 * MINUTE, source: 'device_calendar', kind: 'meeting', ...extra,
});
const standup = ev('Standup', NOW + 55 * MINUTE);

describe('length', () => {
  it('opens with the estimate, ending before the next event when it would run into it', () => {
    expect(defaultLength({ estimate: 45, low: false, untilMin: 55 })).toBe(45);
    expect(defaultLength({ estimate: 90, low: false, untilMin: 55 })).toBe(55);
    expect(defaultLength({ estimate: 90, low: true })).toBe(25);
    expect(defaultLength({ estimate: 90, low: false, untilMin: 6 })).toBe(90); // too close to fit anything: ignore it
  });

  it('offers 25 minutes, the estimate and the time until the next event, shortest first', () => {
    expect(snapPoints({ estimate: 45, untilMin: 55.6, untilTitle: 'Standup' }).map(s => s.label)).toEqual(['25 min', 'Estimate · 45', 'Until standup · 55']);
    expect(snapPoints({ estimate: 25 }).map(s => s.label)).toEqual(['Estimate · 25']);
  });

  it('turns a drag into 5-minute steps and holds on a snap point', () => {
    const snaps = snapPoints({ estimate: 45, untilMin: 53, untilTitle: 'Standup' });
    expect(dragToMinutes(0.5, 60, snaps)).toBe(30);
    expect(dragToMinutes(44 / 60, 60, snaps)).toBe(45);
    expect(dragToMinutes(54.5 / 60, 60, snaps)).toBe(53);
    expect(dragToMinutes(0.01, 60, snaps)).toBe(5);
    expect(dragToMinutes(0, 120, [])).toBe(120);
  });

  it('uses a two-hour face only for long blocks', () => {
    expect(faceMinutes(45, 45)).toBe(60);
    expect(faceMinutes(45, 90)).toBe(120);
  });

  it('reads a touch on the dial clockwise from 12', () => {
    expect(turnsAt(0, -1)).toBeCloseTo(0);
    expect(turnsAt(1, 0)).toBeCloseTo(0.25);
    expect(turnsAt(0, 1)).toBeCloseTo(0.5);
    expect(turnsAt(-1, 0)).toBeCloseTo(0.75);
  });
});

describe('the line under the dial', () => {
  it('says how much time is left before the next event', () => {
    expect(dialLine({ now: NOW, endsAt: NOW + 45 * MINUTE, event: standup, tz: TZ, running: false })).toEqual({ text: '10 min to spare before Standup 09:35', tone: 'calm' });
    expect(dialLine({ now: NOW + 13 * MINUTE, endsAt: NOW + 45 * MINUTE, event: standup, tz: TZ, running: true })?.text).toBe('Standup in 42 min · 10 min to spare');
  });

  it('warns when the block would run into it', () => {
    expect(dialLine({ now: NOW, endsAt: NOW + 70 * MINUTE, event: standup, tz: TZ, running: false })).toEqual({ text: 'Runs 15 min into Standup', tone: 'warn' });
  });

  it('marks the event on the face only while it is ahead and within the turn', () => {
    expect(eventTurns(NOW, standup, 60)).toBeCloseTo(55 / 60);
    expect(eventTurns(NOW, ev('Later', NOW + 90 * MINUTE), 60)).toBeNull();
    expect(nextEvent([ev('Holiday', NOW + MINUTE, { allDay: true }), standup, ev('Past', NOW - MINUTE)], NOW)).toBe(standup);
  });

  it('gives the event time on the wall clock across the hour the clocks go back', () => {
    // 25 October 2026: 03:00 summer time becomes 02:00. The first 02:40 plus 50 minutes is the second 02:30.
    const first = fromWall(2026, 10, 25, 2, 40, TZ);
    const meeting = ev('Call', first + 50 * MINUTE);
    expect(dialLine({ now: first, endsAt: first + 30 * MINUTE, event: meeting, tz: TZ, running: false })?.text).toBe('20 min to spare before Call 02:30');
  });
});

describe('clock', () => {
  it('rounds up so the first second shows the full length', () => {
    expect(clock(45 * 60)).toBe('45:00');
    expect(clock(1937.4)).toBe('32:18');
    expect(clock(75 * 60)).toBe('75:00');
    expect(clock(-3)).toBe('00:00');
  });
});
