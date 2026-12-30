/** The voice card's rules without its look: what `approve` writes, refuses and ignores, and what it subscribes to. */
import { act, createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { atMinuteOfDay, type Task } from '@parabolic/shared';
import type { Utterance } from '../src/state/voice-action';
import type { Chosen } from '../src/components/fab/use-proposal';
import { navigated } from './perf/stubs';
import { EPOCH, withMounted, world } from './perf/setup';

const tz = 'Europe/Rome';
const NOW = Date.parse(EPOCH); // Tuesday 20 Oct 2026, 12:40 in Rome
const at = (days: number, h: number, m = 0) => atMinuteOfDay(NOW + days * 86_400_000, h * 60 + m, tz);
const report: Task = {
  id: 'r', title: 'Write report', projectId: 'inbox', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'admin',
  dependsOn: [], status: 'todo', firstStep: '', contribution: '', steps: [], skipCount: 0, createdAt: NOW, updatedAt: NOW, scheduledAt: at(0, 14),
};
const say = (text: string): Utterance => ({ text, lang: 'en', sure: true });
const MOVE = say('move write report to tomorrow at 15:00');

async function probe(said: Utterance | null) {
  const { useStore } = await world();
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState(s => ({ onboarded: true, storage: 'encrypted', dataLoaded: true, clockMode: 'device', now: NOW, settings: { ...s.settings, timeZone: tz }, tasks: [report], events: [] }));
  navigated.length = 0;
  const { useProposal } = await import('@/components/fab/use-proposal');
  const seen = { renders: 0 } as { renders: number; p: ReturnType<typeof useProposal> };
  function Probe(props: { said: Utterance | null; initial?: Chosen }) {
    seen.renders++;
    seen.p = useProposal(props.said, props.initial);
    return null;
  }
  return { useStore, seen, node: createElement(Probe, { said }), Probe };
}

describe('useProposal', () => {
  it('follows nothing while nothing was said', async () => {
    const { useStore, seen, node } = await probe(null);
    await withMounted(node, async () => {
      const renders = seen.renders;
      await act(async () => { useStore.getState().addTask({ ...report, id: 'n' }); });
      await act(async () => { useStore.getState().syncClock(NOW + 30 * 60_000); });
      await act(async () => { useStore.setState({ activeFocus: null, events: [] }); });
      expect(seen.renders).toBe(renders);
      expect(seen.p).toMatchObject({ world: null, shown: null, draft: '', pending: false, stale: false, check: false, approved: false });
      expect(seen.p.approve()).toBe('ignored');
    });
  });

  it('writes once for two approvals in one tick, keeps showing it, and undoes a move exactly', async () => {
    const { useStore, seen, node } = await probe(MOVE);
    await withMounted(node, async () => {
      const apply = vi.fn(useStore.getState().applyVoiceMove);
      useStore.setState({ applyVoiceMove: apply });
      const verdicts: string[] = [];
      await act(async () => { const { approve } = seen.p; verdicts.push(approve(), approve()); });
      expect(verdicts).toEqual(['done', 'ignored']);
      expect(apply).toHaveBeenCalledTimes(1);
      expect(seen.p.approve()).toBe('ignored');
      expect(seen.p).toMatchObject({ approved: true, stale: false, shown: { kind: 'move', before: 'Today 14:00' } });
      await act(async () => { useStore.getState().toast?.undo?.(); });
      expect(useStore.getState().tasks).toEqual([report]);
      expect(useStore.getState().tasks[0]).toBe(report);
    });
  });

  it('adds a task once and undoes it exactly', async () => {
    const { useStore, seen, node } = await probe(say('buy milk tomorrow at 10:00'));
    await withMounted(node, async () => {
      const verdicts: string[] = [];
      await act(async () => { const { approve } = seen.p; verdicts.push(approve(), approve()); });
      expect(verdicts).toEqual(['done', 'ignored']);
      expect(useStore.getState().tasks).toHaveLength(2);
      await act(async () => { useStore.getState().toast?.undo?.(); });
      expect(useStore.getState().tasks).toEqual([report]);
      expect(useStore.getState().tasks[0]).toBe(report);
    });
  });

  it('refuses a stale offer, writing nothing, then takes an approval', async () => {
    const { useStore, seen, node } = await probe(say('buy milk'));
    await withMounted(node, async () => {
      vi.setSystemTime(new Date(at(1, 0, 5)));
      let verdict = '';
      await act(async () => { verdict = seen.p.approve(); });
      expect(verdict).toBe('refused');
      expect(useStore.getState().tasks).toEqual([report]);
      expect(useStore.getState().toast).toBeNull();
      expect(seen.p).toMatchObject({ stale: true, approved: false });
      await act(async () => { verdict = seen.p.approve(); });
      expect(verdict).toBe('done');
      expect(useStore.getState().tasks).toHaveLength(2);
    });
  });

  it('says focus is done once, writing and opening nothing', async () => {
    const { useStore, seen, node } = await probe(say('start focus on write report'));
    await withMounted(node, async () => {
      const before = useStore.getState();
      const verdicts: string[] = [];
      await act(async () => { const { approve } = seen.p; verdicts.push(approve(), approve()); });
      expect(verdicts).toEqual(['done', 'ignored']);
      expect(seen.p.shown).toMatchObject({ kind: 'focus', task: { id: 'r' } });
      expect(useStore.getState()).toBe(before);
      expect(navigated).toEqual([]);
    });
  });

  it('starts over for new words, in the first render that has them', async () => {
    const { seen, node, Probe } = await probe(MOVE);
    await withMounted(node, async tree => {
      await act(async () => { seen.p.approve(); });
      await act(async () => { seen.p.setDraft('something else'); });
      const next = say('buy milk tomorrow at 10:00');
      await act(async () => { tree.update(createElement(Probe, { said: next })); });
      expect(seen.p).toMatchObject({ draft: next.text, pending: false, approved: false, stale: false, chosen: {}, shown: { kind: 'capture' } });
      // The old edit's timer is gone with it.
      await act(async () => { vi.advanceTimersByTime(300); });
      expect(seen.p.draft).toBe(next.text);
      let verdict = '';
      await act(async () => { verdict = seen.p.approve(); });
      expect(verdict).toBe('done');
    });
  });

  it('turns a choice into a move without writing', async () => {
    const { useStore, seen, node } = await probe(say('move xylophone lesson to tomorrow'));
    await withMounted(node, async () => {
      expect(seen.p.shown?.kind).toBe('pick');
      expect(seen.p.approve()).toBe('ignored');
      const before = useStore.getState();
      await act(async () => { seen.p.choose({ taskId: 'r' }); });
      expect(seen.p).toMatchObject({ shown: { kind: 'move' }, stale: false, chosen: { taskId: 'r' } });
      expect(useStore.getState()).toBe(before);
    });
  });
});
