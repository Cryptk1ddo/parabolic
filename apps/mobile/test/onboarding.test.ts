import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@parabolic/shared';
import { areaId, buildOnboarding, MAX_AREAS, needsSetup, newProjectId } from '../src/state/onboarding';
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

describe('project ids', () => {
  it('gives names with no usable letters their own ids', () => {
    const r = buildOnboarding(NOW, [], ['Работа', 'Учёба'], 'Первая задача');
    const ids = r.projects.map(p => p.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids.every(id => id.length > 0 && id !== '__proto__')).toBe(true);
    expect(r.task?.projectId).toBe(ids[0]);
  });

  it('never gives an id that is taken or unsafe as a key', () => {
    expect(newProjectId('Writing', new Set(['area-writing', 'area-writing-2']))).toBe('area-writing-3');
    expect(newProjectId('__proto__', new Set())).toBe('area-proto');
    expect(newProjectId('!!!', new Set())).toBe('area');
  });
});

describe('needsSetup', () => {
  const fresh = { onboarded: false, tasks: [], projects: [], storage: 'encrypted' as const };

  it('is true for an empty phone that is not set up', () => {
    expect(needsSetup(fresh)).toBe(true);
  });

  it('is false once set up', () => {
    expect(needsSetup({ ...fresh, onboarded: true })).toBe(false);
  });

  it('is false when there is a task or an objective', () => {
    useStore.getState().reset();
    const { tasks, projects } = useStore.getState();
    expect(needsSetup({ ...fresh, tasks: tasks.slice(0, 1) })).toBe(false);
    expect(needsSetup({ ...fresh, projects: projects.slice(0, 1) })).toBe(false);
  });

  it('is false while nothing is saved, and before the data has loaded', () => {
    for (const storage of ['memory', 'blocked', 'loading'] as const) expect(needsSetup({ ...fresh, storage })).toBe(false);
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

  it('adds nothing twice when setup is replayed', () => {
    useStore.getState().completeOnboarding({ areas: ['Writing'] });
    const before = useStore.getState().projects;
    useStore.getState().completeOnboarding({ areas: ['writing'] });
    expect(useStore.getState().projects).toEqual(before);
    expect(useStore.getState().onboarded).toBe(true);
  });
});
