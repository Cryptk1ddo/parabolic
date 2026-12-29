import { describe, expect, it } from 'vitest';
import { fromWall } from '@parabolic/shared';
import { MIGRATIONS, createRepositories, migrate } from '@parabolic/database';
import { nodeDriver } from '../../../packages/database/test/node-driver';
import { DELETE_WORD, EXPORT_FORMAT, buildExport, deleteConfirmed, exportFileName } from '../src/state/export';
import { attachPersistence, load } from '../src/state/persistence';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';

describe('export', () => {
  it('holds everything kept, labelled, without calendar events', () => {
    useStore.getState().reset();
    useStore.getState().saveCheckIn({ energy: 70, notes: 'fine' });
    const s = useStore.getState();
    const out = buildExport(s, s.now, TZ);
    expect(out.format).toBe(EXPORT_FORMAT);
    expect(out.version).toBe(4);
    expect(out.tasks).toBe(s.tasks);
    expect(out.checkIns.at(-1)).toMatchObject({ energy: 70, notes: 'fine' });
    expect(out.projects).toBe(s.projects);
    expect(out.focusSessions).toBe(s.sessions);
    expect(out.timeBlocks.every(e => e.source === 'parabolic')).toBe(true);
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });

  it('includes goals, plan proposals and the agent log in the export', () => {
    useStore.getState().reset();
    const goal = { id: 'g1', projectId: 'polymath', title: 'Launch', doneWhen: 'Sent', importance: 70, status: 'open' as const, createdAt: 1 };
    const proposal = { id: 'plan-r1', milestoneId: 'g1', createdAt: 2, source: { provider: 'scripted' as const, model: 'm' }, taskIds: [], draft: { summary: 's', questions: [], tasks: [] } };
    const event = { id: 'e1', at: 3, runId: 'r1', type: 'plan.proposed' as const, proposalId: 'plan-r1', taskCount: 0 };
    useStore.setState({ milestones: [goal], planProposals: [proposal], agentEvents: [event] });
    const s = useStore.getState();
    const out = buildExport(s, s.now, TZ);
    expect(out.version).toBe(4);
    expect(out.goals).toEqual([goal]);
    expect(out.planProposals).toEqual([proposal]);
    expect(out.agentEvents).toEqual([event]);
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });

  it('includes estimate days in the export', () => {
    useStore.getState().reset();
    useStore.setState({ estimateDays: [{ id: '1970-01-01', date: '1970-01-01', day: 1, readiness: 60, estimateAt10: 62, plannedCount: 3 }] });
    const s = useStore.getState();
    expect(buildExport(s, s.now, TZ).estimateDays).toEqual(s.estimateDays);
  });

  it('names the file by the local date and time', () => {
    expect(exportFileName(fromWall(2026, 11, 2, 9, 30, TZ), TZ)).toBe('parabolic-export-2026-11-02-0930.json');
  });
});

describe('export of what an import needs', () => {
  it('adds the name, the tasks accepted as late and the weather city', () => {
    useStore.getState().reset();
    const place = { name: 'Bari', lat: 41.1, lon: 16.9 };
    useStore.setState({ name: 'Ada', lateAccepted: ['a'], weatherPlace: place });
    const s = useStore.getState();
    expect(buildExport(s, s.now, TZ)).toMatchObject({ name: 'Ada', lateAccepted: ['a'], weatherPlace: place });
    expect(buildExport(s, s.now, TZ)).not.toHaveProperty('incomplete');
  });
});

describe('delete everything', () => {
  it('needs the word typed', () => {
    expect(deleteConfirmed('')).toBe(false);
    expect(deleteConfirmed('del')).toBe(false);
    expect(deleteConfirmed(` ${DELETE_WORD.toUpperCase()} `)).toBe(true);
  });

  it('leaves a database and a store that look like a first launch', async () => {
    useStore.getState().reset();
    useStore.setState({ demo: false, onboarded: true, calendarIds: ['work'], recentSearches: ['gym'] });
    const db = nodeDriver();
    const p = await attachPersistence(useStore, db);
    useStore.getState().saveCheckIn({ energy: 50 });
    useStore.setState({ estimateDays: [{ id: '1970-01-01', date: '1970-01-01', day: 1, readiness: 60, estimateAt10: 62, plannedCount: 3 }] });
    await p.flush();
    expect((await load(db))?.estimateDays).toHaveLength(1);
    await p.wipe();
    p.stop();

    const s = useStore.getState();
    expect(s.estimateDays).toEqual([]);
    expect(s.tasks).toEqual([]);
    expect(s.reports).toEqual([]);
    expect(s.projects).toEqual([]);
    expect(s.onboarded).toBe(false);
    expect(s.calendarIds).toBeNull();
    expect(s.recentSearches).toEqual([]);
    expect(s.demo).toBe(false);
    // The database holds what a first launch saves, and nothing from before.
    const saved = await load(db);
    expect(saved).toMatchObject({ tasks: [], reports: [], projects: [], sessions: [], recommendations: [], events: [], estimateDays: [], onboarded: false });
    expect(saved).not.toHaveProperty('calendarIds');

    // What is set up after the delete survives the next launch.
    const again = await attachPersistence(useStore, db);
    useStore.getState().completeOnboarding({ areas: ['Home'], firstTask: 'Water the plants' });
    await again.flush();
    again.stop();
    expect((await load(db))?.tasks?.map(t => t.title)).toEqual(['Water the plants']);
  });
});

describe('delete everything and the agent records', () => {
  it('leaves no goal, proposal or event in the database or the store', async () => {
    useStore.getState().reset();
    useStore.setState({ demo: false, onboarded: true });
    const db = nodeDriver();
    const p = await attachPersistence(useStore, db);
    useStore.setState({
      milestones: [{ id: 'g1', projectId: 'x', title: 'Launch', doneWhen: 'Sent', importance: 70, status: 'open', createdAt: 1 }],
      planProposals: [{ id: 'plan-r1', milestoneId: 'g1', createdAt: 2, source: { provider: 'scripted', model: 'm' }, taskIds: [], draft: { summary: 's', questions: [], tasks: [] } }],
      agentEvents: [{ id: 'e1', at: 3, runId: 'r1', type: 'plan.proposed', proposalId: 'plan-r1', taskCount: 0 }],
    });
    await p.flush();
    const repos = createRepositories(db);
    expect(await repos.milestones.list()).toHaveLength(1);
    await p.wipe();
    p.stop();
    const s = useStore.getState();
    expect([s.milestones, s.planProposals, s.agentEvents]).toEqual([[], [], []]);
    expect([await repos.milestones.list(), await repos.planProposals.list(), await repos.agentEvents.list()]).toEqual([[], [], []]);
  });
});

describe('the person’s name', () => {
  it('is tidied, kept across a relaunch and removed by delete everything', async () => {
    useStore.getState().reset();
    useStore.setState({ demo: false });
    const db = nodeDriver();
    const p = await attachPersistence(useStore, db);
    useStore.getState().setName('  Ada   Lovelace ');
    await p.flush();
    expect((await load(db))?.name).toBe('Ada Lovelace');
    await p.wipe();
    p.stop();
    expect(useStore.getState().name).toBe('');
    expect((await load(db))?.name).toBe('');
  });
});

describe('an older database', () => {
  it('loads estimate days as empty after the first-version schema is brought up to date', async () => {
    const db = nodeDriver();
    await migrate(db, MIGRATIONS.slice(0, 1));
    await createRepositories(db).meta.set('settings', { ...useStore.getState().settings });
    await migrate(db);
    expect((await load(db))?.estimateDays).toEqual([]);
  });
});
