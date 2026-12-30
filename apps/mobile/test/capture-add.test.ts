/**
 * A spoken task: the draft on the card is what Capture's untouched Add writes, it goes stale with the clock, and its
 * Undo takes back exactly that task.
 */
import { act, createElement } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { atMinuteOfDay, fromWall, type FixedEvent, type Task } from '@parabolic/shared';
import { PARAMS } from './perf/stubs';
import { EPOCH, withMounted, world } from './perf/setup';
import { captureDraft, draftStillFits, type CaptureDraft } from '../src/state/capture';
import { dictatedTitle } from '../src/state/fab-hold';
import { voicePreview } from '../src/state/voice-action';

const tz = 'Europe/Rome';
const NOW = Date.parse(EPOCH); // Tuesday 20 Oct 2026, 12:40 in Rome
const at = (days: number, h: number, m = 0) => atMinuteOfDay(NOW + days * 86_400_000, h * 60 + m, tz);
const lunch: FixedEvent = { id: 'e', title: 'Lunch', start: at(0, 13), end: at(0, 14), source: 'device_calendar', kind: 'meeting' };

async function phone() {
  const { useStore } = await world();
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState(s => ({ onboarded: true, storage: 'encrypted', dataLoaded: true, clockMode: 'device', now: NOW, settings: { ...s.settings, timeZone: tz }, tasks: [], events: [lunch] }));
  const { currentEngineInput } = await import('../src/state/engine');
  const { addDraft } = await import('../src/state/capture-add');
  return { useStore, currentEngineInput, addDraft };
}

/** The draft the card would show for these words. */
function said(text: string, input: Parameters<typeof voicePreview>[2]['input']): CaptureDraft {
  const p = voicePreview(text, 'en', { input, todayPlan: [], activeFocus: null });
  if (p.kind !== 'capture' || !p.draft) throw new Error(`no draft for ${text}`);
  return p.draft;
}

const withoutId = ({ id: _, ...t }: Task) => t;

/** What Capture writes when opened with `title` and Add is pressed with nothing edited. */
async function captureAdds(title: string) {
  const { useStore } = await phone();
  const { default: Capture } = await import('@/app/capture');
  PARAMS.title = title;
  try {
    await withMounted(createElement(Capture), async (tree: ReactTestRenderer) => {
      const footer = tree.root.findAll(n => typeof n.props.label === 'string' && /^Add /.test(n.props.label) && typeof n.props.onPress === 'function')[0]!;
      await act(async () => { (footer.props.onPress as () => void)(); });
    });
  } finally {
    delete PARAMS.title;
  }
  const { tasks, toast } = useStore.getState();
  expect(tasks).toHaveLength(1);
  return { task: withoutId(tasks[0]!), message: toast?.message };
}

describe('a spoken task', () => {
  it.each([
    'buy milk',
    'call the dentist, 15 min.',
    'send the report by friday',
    'water the plants every monday',
    'review the deck tomorrow at 15:00 for 45 min',
    'write the whole handbook, 8 hours', // too long for today and tomorrow
  ])('adds what Capture would add: %s', async text => {
    const expected = await captureAdds(dictatedTitle(text));
    const { useStore, currentEngineInput, addDraft } = await phone();
    const input = currentEngineInput();
    addDraft(said(text, input), input);
    expect(withoutId(useStore.getState().tasks[0]!)).toEqual(expected.task);
    expect(useStore.getState().toast?.message).toBe(expected.message);
  });

  it('gives the offered time with its reason', async () => {
    const { currentEngineInput } = await phone();
    const { slot } = said('buy milk', currentEngineInput());
    expect(slot).toMatchObject({ reason: expect.stringMatching(/\.$/) });
    expect(slot!.end - slot!.start).toBe(30 * 60_000);
  });

  it('has no draft when the title is too short', async () => {
    const { currentEngineInput } = await phone();
    expect(captureDraft('ok', currentEngineInput())).toBeNull();
    expect(captureDraft('', currentEngineInput())).toBeNull();
  });

  it('undoes exactly the task it added, and only while unchanged', async () => {
    const { useStore, currentEngineInput, addDraft } = await phone();
    const before = useStore.getState().tasks;
    let input = currentEngineInput();
    addDraft(said('buy milk', input), input)();
    expect(useStore.getState().tasks).toEqual(before);

    input = currentEngineInput();
    const undo = addDraft(said('buy milk', input), input);
    useStore.setState(s => ({ tasks: s.tasks.map(t => ({ ...t, status: 'done' as const })) }));
    undo();
    expect(useStore.getState().tasks).toHaveLength(1);
    expect(useStore.getState().toast?.message).toBe('Not undone: this task has changed since.');
  });
});

describe('draftStillFits', () => {
  const rome = (month: number, day: number, h: number, m = 0) => fromWall(2026, month, day, h, m, tz);
  const draft = (start: number | null): CaptureDraft => ({
    title: 'Buy milk', minutes: 30, deadline: null, repeat: null,
    slot: start == null ? null : { start, end: start + 30 * 60_000, reason: 'An open 1h window.' },
  });

  it('fails once the offered time has started', () => {
    const d = draft(rome(10, 20, 14));
    expect(draftStillFits(d, rome(10, 20, 13), rome(10, 20, 14), tz)).toBe(true);
    expect(draftStillFits(d, rome(10, 20, 13), rome(10, 20, 14, 1), tz)).toBe(false);
  });

  it('fails once the local day has changed, with or without a time', () => {
    expect(draftStillFits(draft(null), rome(10, 24, 23, 50), rome(10, 24, 23, 59), tz)).toBe(true);
    expect(draftStillFits(draft(null), rome(10, 24, 23, 50), rome(10, 25, 0, 10), tz)).toBe(false);
    expect(draftStillFits(draft(rome(10, 26, 9)), rome(10, 24, 23, 50), rome(10, 25, 0, 10), tz)).toBe(false);
  });

  it('counts local days across a 25 hour and a 23 hour day', () => {
    // Fall back: 24 hours after 00:10 is still 25 October in Rome.
    expect(draftStillFits(draft(null), rome(10, 25, 0, 10), rome(10, 25, 0, 10) + 24 * 3_600_000, tz)).toBe(true);
    // Spring forward: 23 hours after 00:10 on 29 March is already the 30th.
    expect(draftStillFits(draft(null), rome(3, 29, 0, 10), rome(3, 29, 0, 10) + 23 * 3_600_000, tz)).toBe(false);
  });
});
