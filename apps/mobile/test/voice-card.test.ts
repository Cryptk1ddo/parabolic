/**
 * The voice card: what was said is shown with what it would do before anything happens. Nothing is written until
 * Approve or Add task, the button acts on what is on screen, and no Undo claims more than it did.
 */
import { act, createElement } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { atMinuteOfDay, type Task } from '@parabolic/shared';
import { captureDraft } from '../src/state/capture';
import { navigated } from './perf/stubs';
import { EPOCH, flushFrames, withMounted, world } from './perf/setup';
import { holdUtterance, peekUtterance, takeUtterance } from '../src/voice/pending';

const tz = 'Europe/Rome';
const NOW = Date.parse(EPOCH); // Tuesday 20 Oct 2026, 12:40 in Rome
const at = (days: number, h: number, m = 0) => atMinuteOfDay(NOW + days * 86_400_000, h * 60 + m, tz);
const report: Task = {
  id: 'r', title: 'Write report', projectId: 'inbox', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'admin',
  dependsOn: [], status: 'todo', firstStep: '', contribution: '', steps: [], skipCount: 0, createdAt: NOW, updatedAt: NOW, scheduledAt: at(0, 14),
};
const MOVE = 'move write report to tomorrow at 15:00';

async function phone(tasks: Task[] = [report]) {
  const { useStore } = await world();
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState(s => ({ onboarded: true, storage: 'encrypted', dataLoaded: true, clockMode: 'device', now: NOW, settings: { ...s.settings, timeZone: tz }, tasks, events: [] }));
  const { router } = await import('expo-router');
  const back = vi.spyOn(router, 'back');
  navigated.length = 0;
  return { useStore, back };
}

async function card(said: string, run: (tree: ReactTestRenderer, onClose: ReturnType<typeof vi.fn<() => void>>) => Promise<void>, sure = true) {
  const { VoiceCard } = await import('@/components/fab/voice-card');
  const onClose = vi.fn<() => void>();
  await withMounted(createElement(VoiceCard, { said: { text: said, lang: 'en', sure }, onClose }), async tree => {
    await flushFrames();
    await run(tree, onClose);
  });
}

const all = (tree: ReactTestRenderer, label: string) => tree.root.findAll(n => (n.props.label === label || n.props.accessibilityLabel === label) && typeof n.props.onPress === 'function');
const press = async (tree: ReactTestRenderer, label: string) => {
  const node = all(tree, label)[0];
  expect(node, label).toBeDefined();
  await act(async () => { (node!.props.onPress as () => void)(); });
};
const text = (tree: ReactTestRenderer) => tree.root.findAll(n => (n.type as unknown) === 'Text').map(n => n.children.filter((c): c is string => typeof c === 'string').join('')).join(' | ');
const field = (tree: ReactTestRenderer, label: string): ReactTestInstance => tree.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0]!;
const type = async (tree: ReactTestRenderer, value: string) => { await act(async () => { (field(tree, 'What you said').props.onChangeText as (t: string) => void)(value); }); };
const CHANGED = 'This changed while you were looking. Check it again.';

describe('the voice card', () => {
  it('shows the change and its reason and writes nothing', async () => {
    const { useStore } = await phone();
    const before = useStore.getState().tasks;
    await card(MOVE, async tree => {
      expect(text(tree)).toContain('Tomorrow 15:00–15:30');
      expect(text(tree)).toContain('You asked to move it to tomorrow at 15:00.');
      expect(text(tree)).not.toContain('Check this text');
    });
    expect(useStore.getState().tasks).toBe(before);
    expect(useStore.getState().recommendations).toEqual([]);
  });

  it('says to check words it was not sure of', async () => {
    await phone();
    await card(MOVE, async tree => { expect(text(tree)).toContain('Check this text'); }, false);
  });

  it('moves on Approve, says where, and undoes exactly', async () => {
    const { useStore } = await phone();
    await card(MOVE, async tree => {
      await press(tree, 'Approve move');
      expect(useStore.getState().tasks[0]?.scheduledAt).toBe(at(1, 15));
      expect(useStore.getState().toast?.message).toBe('Moved to tomorrow 15:00. Fixed events untouched.');
      expect(text(tree)).not.toContain(CHANGED);
      await act(async () => { useStore.getState().toast?.undo?.(); });
      expect(useStore.getState().tasks[0]).toBe(report);
    });
  });

  it.each([
    ['edited', { title: 'Write the report' }, 'Time put back. Your other changes are kept.', at(0, 14)],
    ['kept', { status: 'done' as const }, 'Not undone: this task has changed since.', at(1, 15)],
  ])('says what an Undo could not do (%s)', async (_note, patch, said, scheduledAt) => {
    const { useStore } = await phone();
    await card(MOVE, async tree => {
      await press(tree, 'Approve move');
      const undo = useStore.getState().toast?.undo;
      await act(async () => { useStore.setState(s => ({ tasks: s.tasks.map(t => ({ ...t, ...patch })) })); });
      await act(async () => { undo?.(); });
      expect(useStore.getState().toast?.message).toBe(said);
      expect(useStore.getState().tasks[0]?.scheduledAt).toBe(scheduledAt);
    });
  });

  it('says so when the preview changes while being looked at', async () => {
    const { useStore } = await phone();
    await card(MOVE, async tree => {
      await act(async () => { useStore.setState({ events: [{ id: 'e', title: 'Client call', start: at(1, 15), end: at(1, 16), source: 'device_calendar', kind: 'meeting' }] }); });
      expect(text(tree)).toContain(CHANGED);
      expect(text(tree)).toContain('Client call');
      expect(useStore.getState().tasks[0]).toBe(report);
    });
  });

  it('writes nothing when midnight passed before Approve', async () => {
    const { useStore } = await phone();
    await card('move write report to friday at 15:00', async tree => {
      vi.setSystemTime(new Date(at(1, 9)));
      await press(tree, 'Approve move');
      expect(useStore.getState().tasks[0]).toBe(report);
      expect(useStore.getState().recommendations).toEqual([]);
      expect(text(tree)).toContain(CHANGED);
    });
  });

  it('cannot approve old words while an edit is waiting, then reads the new ones', async () => {
    const { useStore } = await phone();
    await card(MOVE, async tree => {
      await type(tree, 'move write report to tomorrow at 16:00');
      await press(tree, 'Approve move');
      expect(useStore.getState().tasks[0]).toBe(report);
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(text(tree)).toContain('Tomorrow 16:00–16:30');
      expect(text(tree)).not.toContain(CHANGED);
      await press(tree, 'Approve move');
      expect(useStore.getState().tasks[0]?.scheduledAt).toBe(at(1, 16));
    });
  });

  it('takes a time chosen with Adjust through the preview again', async () => {
    const { useStore } = await phone();
    await card(MOVE, async tree => {
      await press(tree, 'Adjust');
      const other = tree.root.findAll(n => /^Tomorrow /.test(String(n.props.accessibilityLabel)) && n.props.accessibilityState?.selected === false && typeof n.props.onPress === 'function')[0]!;
      const picked = String(other.props.accessibilityLabel);
      await press(tree, picked);
      expect(text(tree)).toContain(`${picked}–`);
      expect(text(tree)).not.toContain(CHANGED);
      expect(useStore.getState().tasks[0]).toBe(report);
    });
  });

  it('always offers Adjust, even with no other time or task to choose', async () => {
    await phone();
    await card('start focus on write report', async tree => {
      expect(text(tree)).toContain('Adjust');
      await press(tree, 'Adjust');
      expect(text(tree)).not.toContain('Hide choices');
      expect(navigated).toEqual([]);
    });
  });

  it('asks which task, and waits for Approve after the choice', async () => {
    const other = { ...report, id: 'o', title: 'Write report summary' };
    const { useStore } = await phone([report, other]);
    await card('move write rep to tomorrow at 15:00', async tree => {
      await press(tree, 'Write report summary, Today 14:00');
      expect(text(tree)).toContain('Tomorrow 15:00–15:30');
      expect(useStore.getState().recommendations).toEqual([]);
    });
  });

  it('closes, then starts focus once, saving nothing', async () => {
    const { useStore } = await phone();
    await card('start focus on write report', async (tree, onClose) => {
      await press(tree, 'Start focus');
      await press(tree, 'Start focus');
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(navigated).toEqual([{ pathname: '/focus/[id]', params: { id: 'r' } }]);
      expect(useStore.getState().activeFocus).toBeNull();
      expect(useStore.getState().tasks[0]).toBe(report);
    });
  });

  it('offers capture with every word for something it cannot do', async () => {
    await phone();
    await card('Move the sofa to the garage', async (tree, onClose) => {
      await press(tree, 'Open as capture');
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(navigated).toEqual([{ pathname: '/capture', params: { title: 'Move the sofa to the garage' } }]);
    });
  });

  it('only fills the field on “Did you mean”', async () => {
    const { useStore } = await phone();
    await card('mov write report to tomorrow at 15:00', async tree => {
      await press(tree, 'Did you mean “move write report to tomorrow at 15:00”?');
      expect(field(tree, 'What you said').props.value).toBe('move write report to tomorrow at 15:00');
      expect(useStore.getState().tasks[0]).toBe(report);
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(text(tree)).toContain('Tomorrow 15:00–15:30');
    });
  });

  it('counts changes, and names what kind each is', async () => {
    const { changesReady } = await import('@/components/fab/voice-card');
    expect(changesReady(1)).toBe('1 change ready');
    expect(changesReady(2)).toBe('2 changes ready');
    await phone();
    await card(MOVE, async tree => {
      expect(text(tree)).toContain('1 change ready');
      expect(text(tree)).toContain('MOVE');
    });
    await card('carry write report to tomorrow', async tree => { expect(text(tree)).toContain('CARRY'); });
    await card('start focus on write report', async tree => { expect(text(tree)).toContain('FOCUS'); });
  });

  it('asks to close on Decline without writing or navigating', async () => {
    const { useStore, back } = await phone();
    await card(MOVE, async (tree, onClose) => {
      await press(tree, 'Decline');
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(back).not.toHaveBeenCalled();
    expect(navigated).toEqual([]);
    expect(useStore.getState().tasks[0]).toBe(report);
  });

  it('asks to close once the confirmed state has been seen', async () => {
    await phone();
    await card(MOVE, async (tree, onClose) => {
      await press(tree, 'Approve move');
      expect(onClose).not.toHaveBeenCalled();
      await act(async () => { vi.advanceTimersByTime(600); });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('offers three candidates, then all of them', async () => {
    const tasks = ['a', 'b', 'c', 'd', 'e'].map(id => ({ ...report, id, title: `Write report ${id}${id}${id}` }));
    await phone(tasks);
    await card('move xylophone lesson to tomorrow', async tree => {
      expect(text(tree)).toContain('Choose a task');
      const rows = () => tasks.filter(t => all(tree, `${t.title}, Today 14:00`).length > 0).length;
      expect(rows()).toBe(3);
      await press(tree, 'Show all');
      expect(rows()).toBe(5);
      expect(all(tree, 'Show all')).toEqual([]);
    });
  });
});

describe('a new task on the card', () => {
  const SAID = 'buy milk tomorrow at 10:00';
  const added = (useStore: Awaited<ReturnType<typeof phone>>['useStore']) => useStore.getState().tasks.filter(t => t.id !== 'r');

  it('shows the task, its time and why, and writes nothing', async () => {
    const { useStore } = await phone();
    const before = useStore.getState().tasks;
    await card(SAID, async tree => {
      expect(text(tree)).toContain('1 change ready');
      expect(text(tree)).toContain('NEW');
      expect(text(tree)).toContain('Buy milk');
      expect(text(tree)).toContain('Task · Tomorrow 10:00–10:30');
      const reason = captureDraft('Buy milk tomorrow at 10:00', { now: NOW, settings: useStore.getState().settings, tasks: before, events: [] })?.slot?.reason;
      expect(reason).toBeTruthy();
      expect(text(tree)).toContain(reason);
      expect(all(tree, 'Open as capture')).toEqual([]);
    });
    expect(useStore.getState().tasks).toBe(before);
  });

  it('adds it once, says when, and undoes exactly', async () => {
    const { useStore } = await phone();
    await card(SAID, async (tree, onClose) => {
      await press(tree, 'Add task');
      await press(tree, 'Add task');
      expect(added(useStore)).toHaveLength(1);
      expect(added(useStore)[0]).toMatchObject({ title: 'Buy milk', scheduledAt: at(1, 10), estimateMin: 30 });
      expect(useStore.getState().toast?.message).toBe('Added at 10:00 to 10:30.');
      // What was approved stays on screen, although the world now holds it.
      expect(text(tree)).toContain('Task · Tomorrow 10:00–10:30');
      expect(text(tree)).not.toContain(CHANGED);
      // No way into Capture with words that are already a task.
      expect(all(tree, 'Adjust')[0]?.props.disabled).toBe(true);
      await act(async () => { useStore.getState().toast?.undo?.(); });
      expect(useStore.getState().tasks).toEqual([report]);
      await act(async () => { vi.advanceTimersByTime(600); });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('cannot add old words while an edit is waiting', async () => {
    const { useStore } = await phone();
    await card(SAID, async tree => {
      await type(tree, 'buy bread tomorrow at 11:00');
      await press(tree, 'Add task');
      expect(added(useStore)).toEqual([]);
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(text(tree)).not.toContain(CHANGED);
      await press(tree, 'Add task');
      expect(added(useStore)[0]).toMatchObject({ title: 'Buy bread', scheduledAt: at(1, 11) });
    });
  });

  it('says so when its time moves by itself', async () => {
    const { useStore } = await phone();
    await card('buy milk', async tree => {
      expect(text(tree)).not.toContain(CHANGED);
      await act(async () => { useStore.getState().syncClock(NOW + 30 * 60_000); });
      expect(text(tree)).toContain(CHANGED);
    });
  });

  it.each([['its time has started', 0, 13, 30], ['midnight has passed', 1, 0, 5]])('adds nothing once %s', async (_why, days, h, m) => {
    const { useStore } = await phone();
    await card('buy milk', async tree => {
      vi.setSystemTime(new Date(at(days, h, m)));
      await press(tree, 'Add task');
      expect(added(useStore)).toEqual([]);
      expect(useStore.getState().toast).toBeNull();
      expect(useStore.getState().now).toBe(at(days, h, m));
      expect(text(tree)).toContain(CHANGED);
      // The rebuilt offer can be approved.
      await press(tree, 'Add task');
      expect(added(useStore)[0]?.scheduledAt).toBeGreaterThanOrEqual(at(days, h, m));
    });
  });

  it('says it has no time yet, and queues it', async () => {
    const { useStore } = await phone();
    useStore.setState({ events: [{ id: 'e', title: 'Offsite', start: at(0, 0), end: at(20, 0), source: 'device_calendar', kind: 'meeting' }] });
    await card('buy milk', async tree => {
      expect(text(tree)).toContain('Task · No time yet');
      expect(text(tree)).toContain('There is no free time for it yet, so it joins your queue.');
      await press(tree, 'Add task');
      expect(added(useStore)[0]?.scheduledAt).toBeUndefined();
    });
  });

  it('adjusts in capture, with the words and the check flag', async () => {
    const { useStore } = await phone();
    await card('buy milk', async (tree, onClose) => {
      expect(text(tree)).toContain('Check this text');
      await press(tree, 'Adjust');
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(navigated).toEqual([{ pathname: '/capture', params: { title: 'Buy milk', check: '1' } }]);
    }, false);
    expect(useStore.getState().tasks).toEqual([report]);
  });

  it('offers only capture when the title is too short to add', async () => {
    await phone();
    await card('a', async tree => {
      expect(all(tree, 'Add task')).toEqual([]);
      expect(text(tree)).toContain('Nothing changed');
      await press(tree, 'Open as capture');
      expect(navigated).toEqual([{ pathname: '/capture', params: { title: 'A' } }]);
    });
  });
});

describe('the sheet that holds the card', () => {
  async function sheet(text: string | null, run: (tree: ReactTestRenderer) => Promise<void>) {
    takeUtterance();
    if (text != null) holdUtterance({ text, lang: 'en', sure: true });
    const { default: VoiceAction } = await import('@/app/voice-action');
    await withMounted(createElement(VoiceAction), async tree => {
      await flushFrames();
      await run(tree);
    });
  }

  it('shows what was held, once, and goes back on Decline', async () => {
    const { back } = await phone();
    await sheet(MOVE, async tree => {
      expect(peekUtterance()).toBeNull();
      await press(tree, 'Decline');
      expect(back).toHaveBeenCalledTimes(1);
    });
  });

  it('closes at once when nothing was said', async () => {
    const { back } = await phone();
    await sheet(null, async () => { expect(back).toHaveBeenCalledTimes(1); });
  });
});
