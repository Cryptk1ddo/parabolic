import { describe, expect, it } from 'vitest';
import {
  agentStatus, board, boardLines, cancelMission, currentMission, decide, demoSource, history, historyGroups, historySummary,
  permissionSummary, renameAgent, setPermission, shipped, stepLine, stepSpend, teamCounts, teamRows, type Org,
} from '../src/state/holding';

const NOW = Date.UTC(2026, 10, 5, 9, 0);
const org = () => demoSource.load(NOW);
const empty: Org = { teams: [], agents: [], missions: [], decisions: [], lastReport: null, demo: true };

describe('the board', () => {
  it('counts decisions, running and blocked missions from the records themselves', () => {
    expect(board(org())).toEqual({ decisions: 2, running: 4, blocked: 1, empty: false });
    expect(boardLines(board(org())).map(l => l.lead + l.rest)).toEqual(['2 decisions need you.', '4 missions running.', '1 blocked.']);
  });

  it('drops lines that are zero, uses the singular, and says so when nothing needs you', () => {
    expect(boardLines({ decisions: 1, running: 0, blocked: 0, empty: false }).map(l => l.lead + l.rest)).toEqual(['1 decision needs you.']);
    expect(boardLines(board(empty)).map(l => l.lead + l.rest)).toEqual(['Nothing needs you.']);
    expect(board(empty).empty).toBe(true);
  });
});

describe('team rows', () => {
  it('shows a blocked team in its blocker’s words, never a percentage', () => {
    const finance = teamRows(org()).find(r => r.team.id === 'finance');
    expect(finance).toMatchObject({ tone: 'blocked', marks: ['blocked'], line: 'Blocked: needs read access to the bank export' });
    for (const r of teamRows(org())) expect(r.line).not.toMatch(/%/);
  });

  it('marks each open mission once, running first, and calls a team with none idle', () => {
    const rows = teamRows(org());
    expect(rows.find(r => r.team.id === 'eng')?.marks).toEqual(['running', 'running', 'needs']);
    expect(rows.find(r => r.team.id === 'research')?.marks).toEqual(['running', 'queued']);
    expect(rows.find(r => r.team.id === 'ops')).toMatchObject({ marks: [], line: 'Nothing assigned', tone: 'idle' });
  });

  it('says when a running mission has not reported, instead of inventing activity', () => {
    const o = org();
    const silent = { ...o, missions: o.missions.map(m => (m.teamId === 'eng' ? { ...m, report: undefined } : m)) };
    expect(teamRows(silent).find(r => r.team.id === 'eng')?.line).toMatch(/no report yet$/);
  });
});

describe('deciding', () => {
  it('approving queues the mission (it has not run yet) and removes the decision', () => {
    const r = decide(org(), 'd-merge', 'approved');
    expect(r?.org.decisions.map(d => d.id)).toEqual(['d-publish']);
    expect(r?.org.missions.find(m => m.id === 'm-merge')?.state).toBe('queued');
  });

  it('declining cancels the mission and files it in history as declined', () => {
    const m = decide(org(), 'd-publish', 'declined', NOW)?.org.missions.find(x => x.id === 'm-pricing');
    expect(m).toMatchObject({ state: 'cancelled', verdict: 'declined', doneAt: NOW });
  });

  it('cancelling a mission drops the decision waiting on it, and undo restores both', () => {
    const before = org();
    const r = cancelMission(before, 'm-merge', NOW);
    expect(r?.org.decisions.map(d => d.id)).toEqual(['d-publish']);
    expect(r?.org.missions.find(m => m.id === 'm-merge')?.state).toBe('cancelled');
    expect(r?.undo).toBe(before);
    expect(cancelMission(before, 'm-copy', NOW)).toBeNull();
  });

  it('undo restores the organisation exactly', () => {
    const before = org();
    const r = decide(before, 'd-merge', 'approved');
    expect(r?.undo).toEqual(org());
    expect(r?.undo).toBe(before);
  });

  it('ignores a decision that no longer exists', () => {
    expect(decide(org(), 'gone', 'approved')).toBeNull();
  });
});

describe('agents and history', () => {
  it('renames an agent, trimmed, and keeps the old name for a blank one', () => {
    expect(renameAgent(org(), 'forge', '  Anvil ').agents.find(a => a.id === 'forge')?.name).toBe('Anvil');
    expect(renameAgent(org(), 'forge', '   ').agents.find(a => a.id === 'forge')?.name).toBe('Forge');
  });

  it('lists only completed missions from the window, newest first', () => {
    expect(shipped(org(), NOW - 7 * 86_400_000).map(m => m.id)).toEqual(['m-copy', 'm-rotation']);
    expect(shipped(org(), NOW - 1.5 * 86_400_000).map(m => m.id)).toEqual(['m-copy']);
  });
});

describe('agents', () => {
  it('gives each agent its most urgent status, and offline when not connected', () => {
    const o = org();
    expect(agentStatus(o, 'forge')).toBe('needs');
    expect(agentStatus(o, 'sentry')).toBe('running');
    expect(agentStatus(o, 'scout')).toBe('queued');
    expect(agentStatus(o, 'ledger')).toBe('blocked');
    expect(agentStatus(o, 'concierge')).toBe('idle');
    expect(agentStatus(o, 'courier')).toBe('offline');
  });

  it('puts a running mission first and counts steps from the plan', () => {
    const m = currentMission(org(), 'forge');
    expect(m?.id).toBe('m-export');
    expect(m && stepLine(m)).toBe('Step 3 of 4');
    expect(stepLine({ ...m!, steps: [] })).toBeNull();
  });

  it('changes one permission and summarises what it does alone and asks first', () => {
    const o = setPermission(org(), 'forge', 'merge', 'alone');
    const forge = o.agents.find(a => a.id === 'forge')!;
    expect(permissionSummary(forge).alone).toContain('Merge into main');
    expect(permissionSummary(forge).ask).toEqual(['Add a dependency']);
  });

  it('steps the spend limit by $1 up to $10, then $5, never under $1', () => {
    expect(stepSpend(5, 1)).toBe(6);
    expect(stepSpend(10, 1)).toBe(15);
    expect(stepSpend(15, -1)).toBe(10);
    expect(stepSpend(10, -1)).toBe(9);
    expect(stepSpend(1, -1)).toBe(1);
  });

  it('says a team’s open missions in words', () => {
    const rows = teamRows(org());
    expect(teamCounts(rows.find(r => r.team.id === 'eng')!)).toBe('2 running · 1 needs you');
    expect(teamCounts(rows.find(r => r.team.id === 'ops')!)).toBe('Idle · nothing assigned');
  });
});

describe('history', () => {
  const month = NOW - 30 * 86_400_000;
  it('includes what you declined, counts each kind, and filters by team', () => {
    const all = history(org(), month);
    expect(historySummary(all)).toBe('5 shipped · 1 declined');
    expect(history(org(), month, 'design').map(m => m.id)).toEqual(['m-copy', 'm-playful']);
  });

  it('groups by this week, last week and earlier, dropping empty groups', () => {
    const groups = historyGroups(history(org(), month), NOW);
    expect(groups.map(g => [g.title, g.items.length])).toEqual([['This week', 3], ['Last week', 3]]);
  });
});
