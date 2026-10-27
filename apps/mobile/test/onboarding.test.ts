import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@parabolic/shared';
import { areaId, buildOnboarding, MAX_AREAS } from '../src/state/onboarding';
import { useStore } from '../src/state/store';

const NOW = 1_700_000_000_000;
const existing: Project[] = [{ id: 'studio', name: 'DFRNT Studio', goal: 'Reach €10,000 monthly revenue' }];

describe('buildOnboarding', () => {
  it('turns each chosen area into a project with a stable id', () => {
    const r = buildOnboarding(NOW, existing, ['Work project', 'Home and life'], undefined);
    expect(r.projects.map(p => p.name)).toEqual(['Work project', 'Home and life']);
    expect(r.projects.map(p => p.id)).toEqual(['area-work-project', 'area-home-and-life']);
    expect(areaId('  Home and life ')).toBe('area-home-and-life');
  });

  it('does not duplicate an existing project or a repeated area, ignoring case', () => {
    const r = buildOnboarding(NOW, existing, ['dfrnt studio', 'Learning', 'learning', ' LEARNING '], undefined);
    expect(r.projects.map(p => p.name)).toEqual(['Learning']);
  });

  it('caps the number of areas', () => {
    const many = Array.from({ length: 12 }, (_, i) => `Area ${i}`);
    expect(buildOnboarding(NOW, [], many, undefined).projects).toHaveLength(MAX_AREAS);
  });

  it('puts the first task in the first chosen area', () => {
    const r = buildOnboarding(NOW, existing, ['Writing', 'Learning'], '  Draft the Q4 brief ');
    expect(r.task?.title).toBe('Draft the Q4 brief');
    expect(r.task?.projectId).toBe('area-writing');
    expect(r.task?.status).toBe('todo');
    expect(r.task?.createdAt).toBe(NOW);
  });

  it('puts the task in an existing project when that area already exists', () => {
    const r = buildOnboarding(NOW, existing, ['DFRNT Studio'], 'Ship the landing page');
    expect(r.projects).toEqual([]);
    expect(r.task?.projectId).toBe('studio');
  });

  it('adds no task for a missing, too short or homeless title', () => {
    expect(buildOnboarding(NOW, existing, ['Writing'], undefined).task).toBeUndefined();
    expect(buildOnboarding(NOW, existing, ['Writing'], 'ab').task).toBeUndefined();
    expect(buildOnboarding(NOW, existing, [], 'Draft the Q4 brief').task).toBeUndefined();
  });
});

describe('completeOnboarding', () => {
  beforeEach(() => { useStore.getState().reset(); useStore.setState({ onboarded: false }); });

  it('starts not onboarded', () => {
    expect(useStore.getState().onboarded).toBe(false);
  });

  it('adds projects and the first task, and marks onboarding done', () => {
    const before = useStore.getState();
    before.completeOnboarding({ areas: ['Writing'], firstTask: 'Outline chapter one' });
    const after = useStore.getState();
    expect(after.onboarded).toBe(true);
    expect(after.projects).toHaveLength(before.projects.length + 1);
    expect(after.tasks[0]?.title).toBe('Outline chapter one');
    expect(after.tasks).toHaveLength(before.tasks.length + 1);
  });

  it('can finish with nothing chosen without touching the data', () => {
    const before = useStore.getState();
    before.completeOnboarding({ areas: [] });
    const after = useStore.getState();
    expect(after.onboarded).toBe(true);
    expect(after.projects).toBe(before.projects);
    expect(after.tasks).toBe(before.tasks);
  });

  it('is not undone by resetting demo data', () => {
    useStore.getState().completeOnboarding({ areas: [] });
    useStore.getState().reset();
    expect(useStore.getState().onboarded).toBe(true);
  });

  it('can be replayed', () => {
    useStore.getState().completeOnboarding({ areas: [] });
    useStore.getState().restartOnboarding();
    expect(useStore.getState().onboarded).toBe(false);
  });
});
