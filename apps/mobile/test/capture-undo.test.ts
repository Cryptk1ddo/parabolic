/**
 * Capture after talking: it asks to check uncertain words, and its Undo takes away only the task it added.
 */
import { act, createElement } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { atMinuteOfDay, type Task } from '@parabolic/shared';
import { PARAMS } from './perf/stubs';
import { EPOCH, withMounted, world } from './perf/setup';

const tz = 'Europe/Rome';
const NOW = Date.parse(EPOCH); // Tuesday 20 Oct 2026, 12:40 in Rome
const at = (days: number, h: number, m = 0) => atMinuteOfDay(NOW + days * 86_400_000, h * 60 + m, tz);
const report: Task = {
  id: 'r', title: 'Write report', projectId: 'inbox', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'admin',
  dependsOn: [], status: 'todo', firstStep: '', contribution: '', steps: [], skipCount: 0, createdAt: NOW, updatedAt: NOW, scheduledAt: at(0, 14),
};

async function phone(tasks: Task[] = [report]) {
  const { useStore } = await world();
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState(s => ({ onboarded: true, storage: 'encrypted', dataLoaded: true, clockMode: 'device', now: NOW, settings: { ...s.settings, timeZone: tz }, tasks, events: [] }));
  return { useStore };
}

const text = (tree: ReactTestRenderer) => tree.root.findAll(n => (n.type as unknown) === 'Text').map(n => n.children.filter((c): c is string => typeof c === 'string').join('')).join(' | ');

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
