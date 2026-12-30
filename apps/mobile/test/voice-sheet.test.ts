/**
 * The sheet that shows what was said before anything happens, and Capture's Undo: nothing is written until Approve or
 * Add, Approve acts on what is on screen, and no Undo claims more than it did.
 */
import { act, createElement } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { atMinuteOfDay, type Task } from '@parabolic/shared';
import { PARAMS, navigated } from './perf/stubs';
import { EPOCH, flushFrames, withMounted, world } from './perf/setup';
import { holdUtterance, takeUtterance } from '../src/voice/pending';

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

async function sheet(text: string | null, run: (tree: ReactTestRenderer) => Promise<void>, sure = true) {
  takeUtterance();
  if (text != null) holdUtterance({ text, lang: 'en', sure });
  const { default: VoiceAction } = await import('@/app/voice-action');
  await withMounted(createElement(VoiceAction), async tree => {
    await flushFrames();
    await run(tree);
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

describe('the voice preview sheet', () => {
  it('shows the change and its reason and writes nothing', async () => {
    const { useStore } = await phone();
    const before = useStore.getState().tasks;
    await sheet(MOVE, async tree => {
      expect(text(tree)).toContain('Tomorrow 15:00–15:30');
      expect(text(tree)).toContain('You asked to move it to tomorrow at 15:00.');
      expect(text(tree)).not.toContain('Check this text');
    });
    expect(useStore.getState().tasks).toBe(before);
    expect(useStore.getState().recommendations).toEqual([]);
  });

  it('says to check words it was not sure of', async () => {
    await phone();
    await sheet(MOVE, async tree => { expect(text(tree)).toContain('Check this text'); }, false);
  });

  it('moves on Approve, says where, and undoes exactly', async () => {
    const { useStore } = await phone();
    await sheet(MOVE, async tree => {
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
    await sheet(MOVE, async tree => {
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
    await sheet(MOVE, async tree => {
      await act(async () => { useStore.setState({ events: [{ id: 'e', title: 'Client call', start: at(1, 15), end: at(1, 16), source: 'device_calendar', kind: 'meeting' }] }); });
      expect(text(tree)).toContain(CHANGED);
      expect(text(tree)).toContain('Client call');
      expect(useStore.getState().tasks[0]).toBe(report);
    });
  });

  it('writes nothing when midnight passed before Approve', async () => {
    const { useStore } = await phone();
    await sheet('move write report to friday at 15:00', async tree => {
      vi.setSystemTime(new Date(at(1, 9)));
      await press(tree, 'Approve move');
      expect(useStore.getState().tasks[0]).toBe(report);
      expect(useStore.getState().recommendations).toEqual([]);
      expect(text(tree)).toContain(CHANGED);
    });
  });

  it('cannot approve old words while an edit is waiting, then reads the new ones', async () => {
    const { useStore } = await phone();
    await sheet(MOVE, async tree => {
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
    await sheet(MOVE, async tree => {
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
    await sheet('start focus on write report', async tree => {
      expect(text(tree)).toContain('Adjust');
      await press(tree, 'Adjust');
      expect(text(tree)).not.toContain('Hide choices');
      expect(navigated).toEqual([]);
    });
  });

  it('asks which task, and waits for Approve after the choice', async () => {
    const other = { ...report, id: 'o', title: 'Write report summary' };
    const { useStore } = await phone([report, other]);
    await sheet('move write rep to tomorrow at 15:00', async tree => {
      await press(tree, 'Write report summary, Today 14:00');
      expect(text(tree)).toContain('Tomorrow 15:00–15:30');
      expect(useStore.getState().recommendations).toEqual([]);
    });
  });

  it('starts focus by replacing itself, saving nothing', async () => {
    const { useStore } = await phone();
    await sheet('start focus on write report', async tree => {
      await press(tree, 'Start focus');
      expect(navigated).toEqual([{ pathname: '/focus/[id]', params: { id: 'r' } }]);
      expect(useStore.getState().activeFocus).toBeNull();
      expect(useStore.getState().tasks[0]).toBe(report);
    });
  });

  it('offers capture with every word for something it cannot do', async () => {
    await phone();
    await sheet('Move the sofa to the garage', async tree => {
      await press(tree, 'Open as capture');
      expect(navigated).toEqual([{ pathname: '/capture', params: { title: 'Move the sofa to the garage' } }]);
    });
  });

  it('only fills the field on “Did you mean”', async () => {
    const { useStore } = await phone();
    await sheet('mov write report to tomorrow at 15:00', async tree => {
      await press(tree, 'Did you mean “move write report to tomorrow at 15:00”?');
      expect(field(tree, 'What you said').props.value).toBe('move write report to tomorrow at 15:00');
      expect(useStore.getState().tasks[0]).toBe(report);
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(text(tree)).toContain('Tomorrow 15:00–15:30');
    });
  });

  it('closes on Decline without writing', async () => {
    const { useStore, back } = await phone();
    await sheet(MOVE, async tree => {
      await press(tree, 'Decline');
      expect(back).toHaveBeenCalledTimes(1);
    });
    expect(useStore.getState().tasks[0]).toBe(report);
  });

  it('closes at once when nothing was said', async () => {
    const { back } = await phone();
    await sheet(null, async () => { expect(back).toHaveBeenCalledTimes(1); });
  });
});

describe('Capture after talking', () => {
  async function capture(run: (tree: ReactTestRenderer) => Promise<void>, params: Record<string, string>) {
    const { default: Capture } = await import('@/app/capture');
    Object.assign(PARAMS, params);
    try {
      await withMounted(createElement(Capture), run);
    } finally {
      for (const k of Object.keys(params)) delete PARAMS[k];
    }
  }
  const add = async (tree: ReactTestRenderer) => {
    const footer = tree.root.findAll(n => typeof n.props.label === 'string' && /^Add /.test(n.props.label) && typeof n.props.onPress === 'function')[0]!;
    await act(async () => { (footer.props.onPress as () => void)(); });
  };

  it('asks to check uncertain words', async () => {
    await phone([]);
    await capture(async tree => { expect(text(tree)).toContain('Check this text'); }, { title: 'Buy milk', check: '1' });
    await capture(async tree => { expect(text(tree)).not.toContain('Check this text'); }, { title: 'Buy milk' });
  });

  it.each(['placed', 'queued'])('undoes exactly the task it added (%s)', async where => {
    const { useStore } = await phone();
    await capture(async tree => {
      if (where === 'queued') {
        const later = tree.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Later') && typeof n.props.onPress === 'function')[0]!;
        await act(async () => { (later.props.onPress as () => void)(); });
      }
      await add(tree);
      expect(useStore.getState().tasks).toHaveLength(2);
      await act(async () => { useStore.getState().toast?.undo?.(); });
      expect(useStore.getState().tasks).toEqual([report]);
    }, { title: 'Buy milk' });
  });

  it('leaves a task that has changed since', async () => {
    const { useStore } = await phone([]);
    await capture(async tree => {
      await add(tree);
      const undo = useStore.getState().toast?.undo;
      await act(async () => { useStore.setState(s => ({ tasks: s.tasks.map(t => ({ ...t, status: 'done' as const })) })); });
      await act(async () => { undo?.(); });
      expect(useStore.getState().tasks).toHaveLength(1);
      expect(useStore.getState().toast?.message).toBe('Not undone: this task has changed since.');
    }, { title: 'Buy milk' });
  });
});
