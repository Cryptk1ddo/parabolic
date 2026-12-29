import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HOUR, type AgentEvent, type HealthSample, type Milestone, type PlanProposal, type Task } from '@parabolic/shared';
import { demoWorld } from '@parabolic/fixtures';
import { MIGRATIONS, applyChanges, clearAll, createRepositories, diffById, isEmpty, migrate, schemaVersion, type Changes } from '../src';
import { nodeDriver } from './node-driver';

const TZ = 'Europe/Rome';
const REF = Date.UTC(2026, 9, 20, 8, 40);
const world = () => demoWorld(REF, { timeZone: TZ, scenario: 'typical', clock: '10:40' });
const none = (): Changes => ({ docs: {}, meta: {} });

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const tempFile = () => { const d = mkdtempSync(join(tmpdir(), 'parabolic-db-')); dirs.push(d); return join(d, 'test.db'); };

describe('migrations', () => {
  it('bring an empty database to the latest schema, once', async () => {
    const db = nodeDriver();
    expect(await schemaVersion(db)).toBe(0);
    expect(await migrate(db)).toBe(MIGRATIONS.length);
    expect(await migrate(db)).toBe(MIGRATIONS.length);
    expect(await schemaVersion(db)).toBe(MIGRATIONS.length);
  });

  it('run only the new ones on an older database', async () => {
    const db = nodeDriver();
    await migrate(db);
    await migrate(db, [...MIGRATIONS, 'CREATE TABLE added_later (id TEXT PRIMARY KEY)']);
    expect(await schemaVersion(db)).toBe(MIGRATIONS.length + 1);
    expect(await db.all('SELECT * FROM added_later')).toEqual([]);
  });

  it('refuse a database from a newer app instead of guessing', async () => {
    const db = nodeDriver();
    await migrate(db, [...MIGRATIONS, 'SELECT 1']);
    await expect(migrate(db)).rejects.toThrow(/newer/);
  });

  it('leave the schema untouched when a migration fails', async () => {
    const db = nodeDriver();
    await migrate(db);
    await expect(migrate(db, [...MIGRATIONS, 'CREATE TABLE half (id TEXT); NOT SQL'])).rejects.toThrow();
    expect(await schemaVersion(db)).toBe(MIGRATIONS.length);
    expect(await db.all("SELECT name FROM sqlite_master WHERE name = 'half'")).toEqual([]);
  });
});

describe('estimate days', () => {
  it('migrate an existing database without losing tasks', async () => {
    const db = nodeDriver();
    await migrate(db, MIGRATIONS.slice(0, 1));
    const t = world().tasks[0]!;
    await createRepositories(db).tasks.upsert(t);
    await migrate(db);
    const repos = createRepositories(db);
    expect(await repos.tasks.list()).toEqual([t]);
    await repos.estimateDays.upsert({ id: '1970-01-01', date: '1970-01-01', day: 1, readiness: 60, estimateAt10: 62, plannedCount: 3 });
    expect(await repos.estimateDays.list()).toHaveLength(1);
    await clearAll(db);
    expect(await repos.estimateDays.list()).toEqual([]);
  });
});

describe('repositories', () => {
  it('keep tasks, sessions, decisions and settings across a relaunch', async () => {
    const file = tempFile();
    const w = world();
    const first = nodeDriver(file);
    await migrate(first);
    const repos = createRepositories(first);
    for (const t of w.tasks) await repos.tasks.upsert(t);
    await repos.sessions.upsert({ id: 's1', taskId: w.tasks[0]!.id, startedAt: w.now - HOUR, endedAt: w.now, plannedMin: 50, activeMin: 48, interruptions: 0, outcome: 'done' });
    await repos.recommendations.upsert({
      id: 'r1', kind: 'move', taskId: w.tasks[0]!.id, reason: 'Low capacity today', factors: [], confidence: 'medium', inputs: [], createdAt: w.now, decision: 'approved', decidedAt: w.now,
    } as never);
    await repos.meta.set('settings', w.settings);
    first.close();

    const again = createRepositories(nodeDriver(file));
    expect(await again.tasks.list()).toEqual(w.tasks);
    expect((await again.sessions.get('s1'))?.activeMin).toBe(48);
    expect((await again.recommendations.get('r1'))?.decision).toBe('approved');
    expect(await again.meta.get('settings')).toEqual(w.settings);
  });

  it('replace a record on upsert and forget it on remove', async () => {
    const db = nodeDriver();
    await migrate(db);
    const { tasks } = createRepositories(db);
    const t = world().tasks[0]!;
    await tasks.upsert(t);
    await tasks.upsert({ ...t, title: 'Renamed' });
    expect((await tasks.list()).map(x => x.title)).toEqual(['Renamed']);
    await tasks.remove(t.id);
    expect(await tasks.get(t.id)).toBeUndefined();
  });

  it('import the same health readings twice without duplicating them', async () => {
    const db = nodeDriver();
    await migrate(db);
    const { healthSamples } = createRepositories(db);
    const samples = world().samples;
    expect(samples.length).toBeGreaterThan(0);
    expect(await healthSamples.upsertMany(samples)).toBe(samples.length);
    // A second import of the same readings, under fresh ids, as another sync would bring them.
    const again: HealthSample[] = samples.map((s, i) => ({ ...s, id: `again-${i}` }));
    expect(await healthSamples.upsertMany(again)).toBe(0);
    const rows = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM health_samples');
    expect(rows[0]!.n).toBe(samples.length);
  });

  it('query health readings by metric and overlapping range', async () => {
    const db = nodeDriver();
    await migrate(db);
    const { healthSamples } = createRepositories(db);
    const s = (id: string, start: number, end: number, metric: HealthSample['metric'] = 'hrv_rmssd'): HealthSample =>
      ({ id, metric, value: 50, unit: 'ms', source: 'test', start, end });
    await healthSamples.upsertMany([s('a', 0, 10), s('b', 10, 20), s('c', 20, 30), s('d', 10, 20, 'resting_hr')]);
    expect((await healthSamples.query('hrv_rmssd', { start: 5, end: 21 })).map(x => x.id)).toEqual(['a', 'b', 'c']);
    expect((await healthSamples.query('hrv_rmssd', { start: 10, end: 20 })).map(x => x.id)).toEqual(['b']);
  });
});

describe('changes', () => {
  const task = (id: string, title = id): Task => ({ ...world().tasks[0]!, id, title });

  it('write only records that changed, and remove the ones that went', () => {
    const a = task('a'); const b = task('b'); const c = task('c');
    const d = diffById([a, b, c], [a, { ...b, title: 'B' }, task('d')]);
    expect(d.upserts.map(x => x.id)).toEqual(['b', 'd']);
    expect(d.removes).toEqual(['c']);
    expect(diffById([a], [a])).toEqual({ upserts: [], removes: [] });
  });

  it('land together, or not at all', async () => {
    const db = nodeDriver();
    await migrate(db);
    const repos = createRepositories(db);
    await repos.tasks.upsert(task('keep'));
    const failing: Changes = { docs: { tasks: { upserts: [task('new')], removes: ['keep'] } }, meta: { broken: undefined } };
    // JSON.stringify(undefined) is not a string, so the meta write fails after the task writes ran.
    await expect(applyChanges(db, failing)).rejects.toThrow();
    expect((await repos.tasks.list()).map(t => t.id)).toEqual(['keep']);

    await applyChanges(db, { docs: { tasks: { upserts: [task('new')], removes: ['keep'] } }, meta: { onboarded: true } });
    expect((await repos.tasks.list()).map(t => t.id)).toEqual(['new']);
    expect(await repos.meta.get('onboarded')).toBe(true);
  });

  it('know when there is nothing to write', () => {
    expect(isEmpty(none())).toBe(true);
    expect(isEmpty({ docs: { tasks: { upserts: [], removes: [] } }, meta: {} })).toBe(true);
    expect(isEmpty({ docs: {}, meta: { onboarded: true } })).toBe(false);
  });

  it('clear everything and keep the schema', async () => {
    const db = nodeDriver();
    await migrate(db);
    const repos = createRepositories(db);
    await repos.tasks.upsert(task('a'));
    await repos.meta.set('onboarded', true);
    await clearAll(db);
    expect(await repos.tasks.list()).toEqual([]);
    expect(await repos.meta.all()).toEqual({});
    expect(await schemaVersion(db)).toBe(MIGRATIONS.length);
  });
});

describe('goals, proposals and the agent log (PAR-136)', () => {
  const milestone: Milestone = { id: 'g1', projectId: 'p1', title: 'Launch', doneWhen: 'Sent', importance: 70, status: 'open', createdAt: 1 };
  const proposal: PlanProposal = {
    id: 'plan-r1', milestoneId: 'g1', createdAt: 2, source: { provider: 'scripted', model: 'm' }, taskIds: [],
    draft: { summary: 's', questions: [], tasks: [] },
  };
  const event: AgentEvent = { id: 'e1', at: 3, runId: 'r1', type: 'plan.proposed', proposalId: 'plan-r1', taskCount: 0 };

  it('migrates a version 2 database holding data to 3 with the data intact', async () => {
    const db = nodeDriver();
    expect(await migrate(db, MIGRATIONS.slice(0, 2))).toBe(2);
    const old = createRepositories(db);
    await old.tasks.upsert({ id: 'kept', title: 'Kept' } as Task);
    await old.estimateDays.upsert({ id: '2026-10-20', date: '2026-10-20', day: 1, readiness: 60, estimateAt10: 62, plannedCount: 3 });
    await old.meta.set('onboarded', true);

    expect(await migrate(db)).toBe(MIGRATIONS.length);
    expect(await schemaVersion(db)).toBe(3);
    const repos = createRepositories(db);
    expect((await repos.tasks.list()).map(t => t.id)).toEqual(['kept']);
    expect(await repos.estimateDays.list()).toHaveLength(1);
    expect(await repos.meta.get('onboarded')).toBe(true);
    expect(await repos.milestones.list()).toEqual([]);
    expect(await repos.planProposals.list()).toEqual([]);
    expect(await repos.agentEvents.list()).toEqual([]);
  });

  it('round-trips the three collections through applyChanges and removes them', async () => {
    const db = nodeDriver();
    await migrate(db);
    await applyChanges(db, { docs: {
      milestones: { upserts: [milestone], removes: [] },
      plan_proposals: { upserts: [proposal], removes: [] },
      agent_events: { upserts: [event], removes: [] },
    }, meta: {} });
    const repos = createRepositories(db);
    expect(await repos.milestones.list()).toEqual([milestone]);
    expect(await repos.planProposals.list()).toEqual([proposal]);
    expect(await repos.agentEvents.list()).toEqual([event]);

    await applyChanges(db, { docs: { milestones: { upserts: [], removes: ['g1'] } }, meta: {} });
    expect(await repos.milestones.list()).toEqual([]);

    await clearAll(db);
    expect(await repos.planProposals.list()).toEqual([]);
    expect(await repos.agentEvents.list()).toEqual([]);
  });
});

describe('an older database with rows in it', () => {
  it.each([1, 2])('at schema %i migrates to the latest with every row intact', async version => {
    const db = nodeDriver();
    await migrate(db, MIGRATIONS.slice(0, version));
    const repos = createRepositories(db);
    const w = world();
    for (const t of w.tasks) await repos.tasks.upsert(t);
    for (const p of w.projects) await repos.projects.upsert(p);
    if (version === 2) await repos.estimateDays.upsert({ id: '1970-01-01', date: '1970-01-01', day: 1, readiness: 60, estimateAt10: 62, plannedCount: 3 });
    await repos.meta.set('name', 'Ada');
    await migrate(db);
    expect(await schemaVersion(db)).toBe(MIGRATIONS.length);
    expect(await repos.tasks.list()).toEqual(w.tasks);
    expect(await repos.projects.list()).toEqual(w.projects);
    expect(await repos.estimateDays.list()).toHaveLength(version - 1);
    expect(await repos.meta.get('name')).toBe('Ada');
  });
});

describe('unreadable rows', () => {
  it('are counted and left where they are', async () => {
    const db = nodeDriver();
    await migrate(db);
    const t = world().tasks[0]!;
    const repos = createRepositories(db);
    await repos.tasks.upsert(t);
    for (const [id, data] of [['a', '{torn'], ['b', 'null'], ['c', '[]'], ['d', '{"title":"no id"}']]) await db.run('INSERT INTO tasks (id, data) VALUES (?, ?)', [id!, data!]);
    expect(await repos.tasks.listReadable()).toEqual({ items: [t], unreadable: 4 });
    expect(await db.all('SELECT id FROM tasks')).toHaveLength(5);
  });

  it('in settings are skipped by all()', async () => {
    const db = nodeDriver();
    await migrate(db);
    await db.run("INSERT INTO meta (key, value) VALUES ('a', '{torn'), ('b', '1')");
    expect(await createRepositories(db).meta.all()).toEqual({ b: 1 });
  });

  it('are copied before a write goes over them', async () => {
    const db = nodeDriver();
    await migrate(db);
    await db.run("INSERT INTO tasks (id, data) VALUES ('a', '{torn')");
    await db.run("INSERT INTO meta (key, value) VALUES ('name', '{worn')");
    const t = { ...world().tasks[0]!, id: 'a' };
    await applyChanges(db, { docs: { tasks: { upserts: [t], removes: [] } }, meta: { name: 'Ada' } });
    const meta = createRepositories(db).meta;
    expect(await meta.get('unreadable:tasks:a')).toBe('{torn');
    expect(await meta.get('unreadable:meta:name')).toBe('{worn');
    expect(await meta.get('name')).toBe('Ada');
    await clearAll(db);
    expect(await meta.all()).toEqual({});
  });

  it('are copied when they parse but have no id, and a readable one is not', async () => {
    const db = nodeDriver();
    await migrate(db);
    const t = world().tasks[0]!;
    await db.run("INSERT INTO tasks (id, data) VALUES ('a', '{\"title\":\"no id\"}'), ('b', '[]'), ('c', ?)", [JSON.stringify({ ...t, id: 'c' })]);
    await applyChanges(db, { docs: { tasks: { upserts: ['a', 'b', 'c'].map(id => ({ ...t, id })), removes: [] } }, meta: {} });
    const meta = createRepositories(db).meta;
    expect(Object.keys(await meta.all()).sort()).toEqual(['unreadable:tasks:a', 'unreadable:tasks:b']);
    expect(await meta.get('unreadable:tasks:a')).toBe('{"title":"no id"}');
  });
});
