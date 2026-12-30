import { describe, expect, it } from 'vitest';
import { constantCapacity, planDays, type EngineInput } from '@parabolic/scheduler';
import { DEFAULT_SETTINGS, atMinuteOfDay, type Task } from '@parabolic/shared';
import { routeFor } from '../src/voice/route';
import { holdUtterance, peekUtterance, takeUtterance } from '../src/voice/pending';
import { voicePreview, type VoiceWorld } from '../src/state/voice-action';
import { useStore } from '../src/state/store';

const tz = 'Europe/Rome';
const NOW = atMinuteOfDay(Date.UTC(2026, 9, 20, 10), 10 * 60, tz);
const c = { now: NOW, tz };
const route = (text: string, lang: 'en' | 'ru' = 'en', sure = true) => routeFor({ text, sure }, lang, c);

describe('where speech goes', () => {
  it('takes a plain sentence to capture with the words as said', () => {
    expect(route('buy milk.')).toEqual({ to: 'capture', title: 'Buy milk', check: false });
  });

  it('drops the word “add” before capture', () => {
    expect(route('add call Sam tomorrow')).toEqual({ to: 'capture', title: 'Call Sam tomorrow', check: false });
  });

  it.each([
    'move write report to tomorrow at 15:00', 'start focus on write report', 'carry write report to tomorrow',
    'delete write report', 'move write report', 'Move the sofa to the garage', 'mov write report to tomorrow',
  ])('takes the command or problem “%s” to the sheet', said => {
    expect(route(said)).toEqual({ to: 'voice-action' });
  });

  it('reads Russian commands too', () => {
    expect(route('перенеси отчёт на завтра', 'ru')).toEqual({ to: 'voice-action' });
    expect(route('позвонить маме', 'ru')).toEqual({ to: 'capture', title: 'Позвонить маме', check: false });
  });

  it.each(['', '   ', '...', 'add'])('goes nowhere on “%s”', said => {
    expect(route(said)).toEqual({ to: 'nothing' });
  });

  it('asks for a check when the words were not certain', () => {
    expect(route('buy milk', 'en', false)).toEqual({ to: 'capture', title: 'Buy milk', check: true });
  });
});

describe('the held utterance', () => {
  const said = { text: 'move report to tomorrow', lang: 'en' as const, sure: true };

  it('can be taken once', () => {
    holdUtterance(said);
    expect(takeUtterance()).toEqual(said);
    expect(takeUtterance()).toBeNull();
  });

  it('can be looked at without being taken, so a state initialiser may run twice', () => {
    holdUtterance(said);
    expect(peekUtterance()).toEqual(said);
    expect(peekUtterance()).toEqual(said);
    takeUtterance();
    expect(peekUtterance()).toBeNull();
  });
});

describe('nothing is written without Approve or Add', () => {
  const task: Task = {
    id: 'r', title: 'Write report', projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'admin',
    dependsOn: [], status: 'todo', firstStep: '', contribution: '', steps: [], skipCount: 0, createdAt: NOW, updatedAt: NOW, scheduledAt: atMinuteOfDay(NOW, 14 * 60, tz),
  };
  const said = [
    'buy milk', 'add call Sam tomorrow', 'move write report to tomorrow at 15:00', 'move write report to tomorrow',
    'start focus on write report', 'start focus', 'carry write report to tomorrow', 'delete write report', 'move nothing to tomorrow at 15:00',
    'mov write report to tomorrow', 'move write report to tomorrow and delete it', 'перенеси отчёт на завтра в три часа',
  ];

  it.each(said)('“%s” ends in capture or the sheet, and previewing writes nothing', text => {
    useStore.setState({ tasks: [task], events: [], recommendations: [], settings: { ...DEFAULT_SETTINGS, timeZone: tz }, now: NOW });
    const input: EngineInput = { now: NOW, settings: { ...DEFAULT_SETTINGS, timeZone: tz }, tasks: [task], events: [], capacity: constantCapacity(70) };
    const world: VoiceWorld = { input, todayPlan: planDays(input, 1)[0] ?? [], activeFocus: null };
    const before = useStore.getState();
    const to = route(text).to;
    expect(['capture', 'voice-action']).toContain(to);
    if (to === 'voice-action') {
      voicePreview(text, 'en', world);
      voicePreview(text, 'en', world, { taskId: 'r', start: atMinuteOfDay(NOW, 16 * 60, tz) });
    }
    expect(useStore.getState()).toBe(before);
  });
});
