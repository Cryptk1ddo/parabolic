import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MINUTE, type FixedEvent, type HealthSample } from '@parabolic/shared';
import type { SqlDriver } from '@parabolic/database';
import { createRepositories } from '@parabolic/database';
import { nodeDriver } from '../../../packages/database/test/node-driver';
import { buildExport } from '../src/state/export';
import { MAX_IMPORT_BYTES, parseImport, pickCancelled, type ImportData } from '../src/state/import';
import { attachPersistence, load, type Persistence } from '../src/state/persistence';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';
const NOT_EXPORT = 'This file isn’t a Parabolic export.';
const NEWER = 'This export was made by a newer version of Parabolic.';

const dirs: string[] = [];
const attached: Persistence[] = [];
const tempFile = () => { const d = mkdtempSync(join(tmpdir(), 'parabolic-imp-')); dirs.push(d); return join(d, 'app.db'); };
const attach = async (db: SqlDriver) => { const p = await attachPersistence(useStore, db); attached.push(p); return p; };
const st = () => useStore.getState();
const ownData = () => { st().reset(); useStore.setState({ demo: false, toast: null, storage: 'encrypted', healthConsent: null, name: '', weatherPlace: null, lateAccepted: [], activeFocus: null }); };
beforeEach(ownData);
afterEach(() => {
  while (attached.length) attached.pop()!.stop();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const goal = { id: 'g1', projectId: 'polymath', title: 'Launch', doneWhen: 'Sent', importance: 70, status: 'open' as const, createdAt: 1 };
const proposal = {
  id: 'plan-r1', milestoneId: 'g1', createdAt: 2, source: { provider: 'scripted' as const, model: 'm' }, taskIds: ['t'],
  draft: { summary: 's', questions: ['q'], tasks: [{ key: 'a', title: 'A', kind: 'deep' as const, demand: 'low' as const, estimateMin: 20, dependsOn: [], firstStep: 'f', doneWhen: 'd', reason: 'r' }] },
};
const logged = { id: 'e1', at: 3, runId: 'r1', type: 'plan.proposed' as const, proposalId: 'plan-r1', taskCount: 1 };
const block = { id: 'mine', title: 'Gym', start: 1000, end: 2000, source: 'parabolic' as const, kind: 'personal' as const };
const place = { name: 'Bari', detail: 'Puglia, Italy', lat: 41.1, lon: 16.9 };

/** A store with something in every kept list. */
function full() {
  const task = st().tasks.find(t => t.status === 'todo')!;
  st().saveCheckIn({ energy: 40, fatigue: 60, notes: 'fine' });
  st().finishSession({ id: 's1', taskId: task.id, startedAt: st().now - 30 * MINUTE, endedAt: st().now, plannedMin: 30, activeMin: 25, interruptions: 1, outcome: 'partial', estimateFeel: 'longer', focusRating: 4 });
  useStore.setState({
    milestones: [goal], planProposals: [proposal], agentEvents: [logged], events: [...st().events, block],
    estimateDays: [{ id: '1970-01-01', date: '1970-01-01', day: 1, readiness: 60, estimateAt10: 62, plannedCount: 3 }],
    recommendations: [{
      id: 'rec', createdAt: 5, kind: 'move', taskId: task.id, reason: 'why', factors: [{ key: 'k', label: 'l', value: 1, weight: 2, points: 3 }], confidence: 'low',
      previousStart: null, inputs: { capacity: 50, capacityConfidence: 'medium', windowMin: 30, missingSignals: ['hrv'] }, decision: 'approved', decidedAt: 6,
    }],
    lateAccepted: [task.id], name: 'Ada', weatherPlace: place,
  });
  return task;
}

const exportText = () => JSON.stringify(buildExport(st(), st().now, TZ), null, 2);
const parsed = (text: string): { data: ImportData; exportedAt: string } => {
  const r = parseImport(text);
  if (!r.ok) throw new Error(r.problem);
  return r;
};
const problem = (text: string) => { const r = parseImport(text); return r.ok ? '(accepted)' : r.problem; };
/** The export of the current store, changed by `edit`. */
const edited = (edit: (o: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const o = JSON.parse(exportText());
  edit(o);
  return JSON.stringify(o);
};

describe('reading an export', () => {
  it('gives back every kept list and setting exactly', () => {
    full();
    const s = st();
    const r = parsed(exportText());
    expect(r.exportedAt).toBe(new Date(s.now).toISOString());
    expect(r.data).toEqual({
      tasks: s.tasks, sessions: s.sessions, reports: s.reports, recommendations: s.recommendations, projects: s.projects,
      events: [block], estimateDays: s.estimateDays, milestones: s.milestones, planProposals: s.planProposals, agentEvents: s.agentEvents,
      settings: s.settings, bias: s.bias, lateAccepted: s.lateAccepted, name: 'Ada', weatherPlace: place,
    });
  });

  it('loads versions 1 to 3, with the later lists empty', () => {
    full();
    const later: Record<number, string[]> = { 1: ['estimateDays', 'goals', 'planProposals', 'agentEvents'], 2: ['goals', 'planProposals', 'agentEvents'], 3: [] };
    for (const [version, missing] of Object.entries(later)) {
      const r = parsed(edited(o => { o.version = Number(version); for (const k of [...missing, 'name', 'lateAccepted', 'weatherPlace']) delete o[k]; }));
      expect(r.data.tasks).toEqual(st().tasks);
      expect(r.data).toMatchObject({ name: '', lateAccepted: [], weatherPlace: null });
      if (missing.includes('goals')) expect([r.data.milestones, r.data.planProposals, r.data.agentEvents]).toEqual([[], [], []]);
      if (missing.includes('estimateDays')) expect(r.data.estimateDays).toEqual([]);
    }
  });

  it('keeps links that point at nothing, as the app already shows them', () => {
    const r = parsed(edited(o => { Object.assign(o.tasks[0], { projectId: 'gone', milestoneId: 'gone', dependsOn: ['gone'] }); }));
    expect(r.data.tasks[0]).toMatchObject({ projectId: 'gone', milestoneId: 'gone', dependsOn: ['gone'] });
  });

  it('says a file that is not an export is not one', () => {
    for (const text of ['', 'hello', '[]', 'null', '{"format":"other","version":4}', exportText().slice(0, 500)]) expect(problem(text)).toBe(NOT_EXPORT);
    expect(problem(edited(o => { o.version = 'four'; }))).toBe(NOT_EXPORT);
    expect(problem(edited(o => { o.exportedAt = 'yesterday'; }))).toBe(NOT_EXPORT);
  });

  it('refuses an export from a newer version', () => {
    expect(problem(edited(o => { o.version = 5; }))).toBe(NEWER);
  });

  it('names the record it cannot read', () => {
    const bad = (i: number, edit: (t: Record<string, unknown>) => void) => problem(edited(o => edit(o.tasks[i])));
    const third = 'Task 3 in this file can’t be read. Nothing was changed.';
    expect(bad(2, t => { delete t.id; })).toBe(third);
    expect(bad(2, t => { t.estimateMin = '30'; })).toBe(third);
    expect(bad(2, t => { t.estimateMin = null; })).toBe(third);
    expect(bad(2, t => { t.status = 'open'; })).toBe(third);
    expect(bad(2, t => { t.kind = '__proto__'; })).toBe(third);
    expect(bad(2, t => { t.steps = 'none'; })).toBe(third);
    expect(bad(2, t => { t.steps = [{ id: 'a' }]; })).toBe(third);
    expect(bad(2, t => { t.dependsOn = [1]; })).toBe(third);
    expect(bad(2, t => { t.deadline = 1e300; })).toBe(third);
    expect(bad(2, t => { t.id = '__proto__'; })).toBe(third);
    expect(problem(edited(o => { o.tasks[2] = null; }))).toBe(third);
  });

  it('checks every other list too', () => {
    full();
    const cases: [string, string, string][] = [
      ['projects', 'name', 'Objective 1'], ['focusSessions', 'activeMin', 'Focus session 1'], ['checkIns', 'recordedAt', 'Check-in 1'],
      ['decisions', 'inputs', 'Decision 1'], ['estimateDays', 'readiness', 'Daily estimate 1'], ['goals', 'doneWhen', 'Goal 1'],
      ['planProposals', 'draft', 'Plan 1'], ['agentEvents', 'type', 'Log entry 1'], ['timeBlocks', 'end', 'Time block 1'],
    ];
    for (const [list, field, label] of cases) expect(problem(edited(o => { delete o[list][0][field]; }))).toBe(`${label} in this file can’t be read. Nothing was changed.`);
  });

  it('refuses a file with a list missing, two records with one id, or unreadable settings', () => {
    full();
    expect(problem(edited(o => { delete o.tasks; }))).toBe('Part of this file is missing. Nothing was changed.');
    expect(problem(edited(o => { o.goals = {}; }))).toBe('Part of this file is missing. Nothing was changed.');
    expect(problem(edited(o => { o.tasks[1].id = o.tasks[0].id; }))).toBe('Two records in this file have the same id. Nothing was changed.');
    const settings = 'The settings in this file can’t be read. Nothing was changed.';
    expect(problem(edited(o => { delete o.settings; }))).toBe(settings);
    expect(problem(edited(o => { o.settings.workdayEnd = o.settings.workdayStart; }))).toBe(settings);
    expect(problem(edited(o => { o.estimateBias.deep = 'x'; }))).toBe(settings);
    expect(problem(edited(o => { o.weatherPlace = { name: 'x' }; }))).toBe(settings);
  });

  it('refuses a file over 20 MB', () => {
    expect(problem(edited(o => { o.padding = 'x'.repeat(MAX_IMPORT_BYTES); }))).toBe('This file is too large to import. Nothing was changed.');
    // Counted in bytes, not characters.
    expect(problem(edited(o => { o.padding = 'é'.repeat(MAX_IMPORT_BYTES / 2); }))).toBe('This file is too large to import. Nothing was changed.');
  });

  it('takes only known settings, and no health readings, consents or prototype keys', () => {
    const text = edited(o => {
      o.settings.extra = 1; o.estimateBias.extra = 2; o.healthSamples = [{ id: 'h' }]; o.healthConsent = { version: '2' }; o.assistantConsent = {};
    }).replace('"format"', '"__proto__":{"polluted":true},"format"').replace('"title"', '"__proto__":{"polluted":true},"title"');
    const r = parsed(text);
    expect(Object.keys(r.data.settings).sort()).toEqual(['adaptToHealth', 'minWindowMin', 'timeZone', 'workdayEnd', 'workdayStart']);
    expect(r.data.bias).not.toHaveProperty('extra');
    expect(Object.keys(r.data).some(k => /health|consent|sample/i.test(k))).toBe(false);
    for (const t of r.data.tasks) expect(Object.getPrototypeOf(t)).toBe(Object.prototype);
    expect(r.data.tasks.some(t => Object.prototype.hasOwnProperty.call(t, '__proto__'))).toBe(false);
  });

  it('says when the export was marked incomplete', () => {
    useStore.setState({ storage: 'memory' });
    expect(parseImport(exportText())).toMatchObject({ ok: true, incomplete: true });
    useStore.setState({ storage: 'encrypted', unreadable: 2 });
    expect(parseImport(exportText())).toMatchObject({ ok: true, incomplete: true });
    useStore.setState({ unreadable: 0 });
    expect(parseImport(exportText())).toMatchObject({ ok: true, incomplete: false });
  });
});

/** What a restore may change, for comparing before and after. */
const snapshot = () => {
  const s = st();
  const by = (l: readonly { id: string }[]) => [...l].sort((a, b) => a.id.localeCompare(b.id));
  return {
    tasks: by(s.tasks), sessions: by(s.sessions), reports: by(s.reports), recommendations: by(s.recommendations), projects: by(s.projects),
    events: by(s.events.filter(e => e.source === 'parabolic')), estimateDays: by(s.estimateDays), milestones: by(s.milestones),
    planProposals: by(s.planProposals), agentEvents: by(s.agentEvents), settings: s.settings, bias: s.bias, lateAccepted: s.lateAccepted,
    name: s.name, weatherPlace: s.weatherPlace, activeFocus: s.activeFocus,
  };
};
const stored = async (db: SqlDriver) => {
  const saved = (await load(db))!;
  const by = <T extends { id: string }>(l: readonly T[] = []) => [...l].sort((a, b) => a.id.localeCompare(b.id));
  return {
    tasks: by(saved.tasks), sessions: by(saved.sessions), reports: by(saved.reports), recommendations: by(saved.recommendations), projects: by(saved.projects),
    events: by(saved.events), estimateDays: by(saved.estimateDays), milestones: by(saved.milestones),
    planProposals: by(saved.planProposals), agentEvents: by(saved.agentEvents), settings: saved.settings, bias: saved.bias, lateAccepted: saved.lateAccepted,
    name: saved.name, weatherPlace: saved.weatherPlace, activeFocus: saved.activeFocus,
  };
};

/** A backup unlike what is on the phone now. */
function otherBackup(): ImportData {
  full();
  useStore.setState({ tasks: st().tasks.slice(0, 2).map(t => ({ ...t, title: `${t.title} (backup)` })), name: 'Backup', settings: { ...st().settings, workdayStart: 9 * 60 } });
  const { data } = parsed(exportText());
  ownData();
  return data;
}

/** This phone: its own task, goal, block, city and an open focus session. */
async function phone(db: SqlDriver) {
  const p = await attach(db);
  st().setName('Me');
  const task = st().tasks.find(t => t.status === 'todo')!;
  st().setActiveFocus({ taskId: task.id, startedAt: st().now, plannedMin: 25, activeMs: 0, runningSince: null, interruptions: 0, capacityAtStart: 50 });
  useStore.setState({ events: [...st().events, { ...block, id: 'here' } as FixedEvent], calendarIds: ['work'] });
  await p.flush();
  return p;
}

describe('restoring a backup', () => {
  it('replaces everything, survives a relaunch, and Undo brings back the phone as it was', async () => {
    const data = otherBackup();
    const file = tempFile();
    const p = await phone(nodeDriver(file));
    const before = snapshot();
    const calendar = st().events.filter(e => e.source !== 'parabolic');

    st().restoreBackup(data);
    expect(st().tasks).toEqual(data.tasks);
    expect(st()).toMatchObject({ name: 'Backup', weatherPlace: place, activeFocus: null, calendarIds: ['work'] });
    expect(st().events.filter(e => e.source !== 'parabolic')).toEqual(calendar);
    expect(st().toast?.message).toBe('Backup imported. Undo brings back everything as it was before.');
    await p.flush();
    expect((await stored(nodeDriver(file))).tasks.map(t => t.title).sort()).toEqual(data.tasks.map(t => t.title).sort());
    expect((await stored(nodeDriver(file))).activeFocus).toBeNull();
    const undo = st().toast!.undo!;

    // A task added after the import goes too: Undo is the phone as it was before.
    st().addTask({ ...data.tasks[0]!, id: 'added-after' });
    await p.flush();
    undo();
    expect(snapshot()).toEqual(before);
    await p.flush();
    expect(await stored(nodeDriver(file))).toEqual(before);
  });

  it('can still be undone after the toast is gone, once, and not after a reload', async () => {
    const data = otherBackup();
    const p = await phone(nodeDriver());
    useStore.setState({ repeatTimes: { a: 540 } });
    const before = snapshot();
    st().restoreBackup(data);
    expect(st().repeatTimes).toEqual({});
    st().clearToast();
    st().addTask({ ...data.tasks[0]!, id: 'added-after' });
    const { run } = st().importUndo!;
    run();
    expect(snapshot()).toEqual(before);
    expect(st().repeatTimes).toEqual({ a: 540 });
    expect(st().importUndo).toBeNull();

    st().addTask({ ...data.tasks[0]!, id: 'later' });
    run(); // a second tap, or the toast's Undo after this one, changes nothing
    expect(st().tasks.some(t => t.id === 'later')).toBe(true);

    st().restoreBackup(data);
    await p.wipe();
    expect(st().importUndo).toBeNull();
  });

  it('tells closing the file picker from a picker that failed', () => {
    expect(pickCancelled({ code: 'ERR_PICKER_CANCELLED', message: 'x' })).toBe(true);
    expect(pickCancelled(new Error('Call failed. → Caused by: The file picker was cancelled by the user'))).toBe(true);
    for (const e of [new Error('No Activity found to handle Intent'), null, 'x', {}]) expect(pickCancelled(e)).toBe(false);
  });

  it('keeps the phone’s time zone, calendars and consent', async () => {
    const data = otherBackup();
    data.settings = { ...data.settings, timeZone: 'Asia/Tokyo', adaptToHealth: true };
    const sample: HealthSample = { id: 'h', metric: 'steps', value: 1, unit: 'count', source: 'x', start: 1, end: 2 };
    useStore.setState({ samples: [sample] });
    const zone = st().settings.timeZone;
    st().restoreBackup(data);
    expect(st().settings).toMatchObject({ timeZone: zone, adaptToHealth: false, workdayStart: 9 * 60 });
    expect(st().healthConsent).toBeNull();
    expect(st().samples).toEqual([sample]);

    ownData();
    st().connectHealth(1);
    st().restoreBackup(data);
    expect(st().settings.adaptToHealth).toBe(true);
    st().disconnectHealth(2);
    st().toast!.undo!();
    expect(st().settings.adaptToHealth).toBe(false);
  });

  it('writes one transaction, so a failing write leaves the old data in the database and the store', async () => {
    const data = otherBackup();
    const real = nodeDriver();
    let broken = false;
    let transactions = 0;
    const flaky: SqlDriver = {
      ...real,
      // Fails part way: the deletes have run by the time the first task is written.
      run: (sql, params) => (broken && sql.startsWith('INSERT INTO tasks') ? Promise.reject(new Error('disk full')) : real.run(sql, params)),
      transaction: work => { transactions++; return real.transaction(() => work(flaky)); },
    };
    const p = await phone(flaky);
    st().setActiveFocus(null);
    await p.flush();
    const before = snapshot();
    const db = await stored(real);

    broken = true;
    transactions = 0;
    st().restoreBackup(data);
    await p.flush();
    broken = false;
    expect(transactions).toBe(1);
    expect(await stored(real)).toEqual(db);
    expect(snapshot()).toEqual(before);
    expect(st().toast?.message).toMatch(/undone/);
  });

  it('keeps a row it could not read, and a copy of one the backup replaces', async () => {
    const data = otherBackup();
    const file = tempFile();
    const db = nodeDriver(file);
    const first = await phone(db);
    first.stop();
    attached.pop();
    const clash = data.tasks[0]!.id;
    await db.run("INSERT INTO tasks (id, data) VALUES ('torn', '{torn') ON CONFLICT (id) DO NOTHING");
    await db.run("UPDATE tasks SET data = '{clash' WHERE id = ?", [clash]);
    const p = await attach(db);
    expect(st().unreadable).toBe(2);

    st().restoreBackup(data);
    await p.flush();
    const rows = await db.all<{ data: string }>("SELECT data FROM tasks WHERE id = 'torn'");
    expect(rows.map(r => r.data)).toEqual(['{torn']);
    expect((await createRepositories(db).meta.get(`unreadable:tasks:${clash}`))).toBe('{clash');
    st().toast!.undo!();
    await p.flush();
    expect(await db.all("SELECT data FROM tasks WHERE id = 'torn'")).toHaveLength(1);
  });

  it('does nothing in demo or memory mode', () => {
    const data = otherBackup();
    for (const state of [{ demo: true }, { storage: 'memory' as const }]) {
      ownData();
      useStore.setState(state);
      const tasks = st().tasks;
      st().restoreBackup(data);
      expect(st().tasks).toBe(tasks);
      expect(st().toast).toBeNull();
    }
  });
});
