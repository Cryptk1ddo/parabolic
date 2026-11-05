/**
 * The AI-led holding company (PAR-088). Atlas, the chief of staff, runs teams of agents; you approve outcomes.
 * Pure: the org is data in, summaries out. Nothing here invents progress. A mission's state is one of eight
 * explicit states, counts are counts of real records, and anything consequential carries its source.
 *
 * The org comes from a `HoldingSource`. Today that is the demo below; a real source (an Orca bridge on the
 * workstation, Hermes) plugs in behind the same shape once ADR 0006 is amended.
 */

export type MissionState = 'proposed' | 'awaiting' | 'queued' | 'running' | 'blocked' | 'failed' | 'completed' | 'cancelled';

export const STATE_LABEL: Record<MissionState, string> = {
  proposed: 'Proposed', awaiting: 'Awaiting approval', queued: 'Queued', running: 'Running',
  blocked: 'Blocked', failed: 'Failed', completed: 'Completed', cancelled: 'Cancelled',
};

/** Where a consequential fact came from. Shown next to it. */
export interface Source { label: string; at: number }

export type Level = 'alone' | 'ask' | 'never';
export const LEVEL_LABEL: Record<Level, string> = { alone: 'Alone', ask: 'Ask', never: 'Never' };

/** One thing an agent may do, and whether it does it alone, asks you first, or never does it. */
export interface Permission { id: string; group: string; label: string; level: Level }

/** Parabolic's own rules. Same for every agent; no setting changes them (AGENTS.md rule 7). */
export const LOCKED_RULES: { label: string; level: Level }[] = [
  { label: 'Read your health, energy or calendar', level: 'never' },
  { label: 'Send, pay, sign or publish', level: 'ask' },
];

export interface Agent {
  id: string;
  name: string;
  role: string;
  /** The tool or model the agent runs on ("Claude Code on the workstation"). */
  runsOn: string;
  connected: boolean;
  /** What it is for, in a sentence. */
  does?: string;
  /** What it works through, each with what it is used for. */
  tools?: { name: string; detail: string }[];
  permissions?: Permission[];
  /** Model spend per mission, in dollars, above which it stops and asks. Null: no limit set. */
  spendLimit?: number | null;
}

export interface Team { id: string; name: string; leadId: string; agentIds: string[] }

export interface Mission {
  id: string;
  title: string;
  teamId: string;
  agentId: string;
  state: MissionState;
  /** What the agent last reported, in its words, with where and when. Never a percentage. */
  report?: { text: string; source: Source };
  /** Why it is blocked or failed: what would unblock it. */
  blocker?: string;
  /** When it finished, for "Shipped this week". */
  doneAt?: number;
  /** What was produced ("Pull request #212 · merged"). */
  output?: string;
  /** What "done" means for this mission, agreed when you approved the plan. */
  doneWhen?: string;
  steps?: Step[];
  /** Your verdict, when a decision closed it. A declined mission is cancelled and keeps your note. */
  verdict?: 'approved' | 'declined';
  note?: string;
  /** Spend so far, as the tool reported it ("$1.80 used"). */
  spend?: string;
}

/** A step of a mission's plan. `detail` carries its time and source; nothing is estimated. */
export interface Step { title: string; state: 'done' | 'running' | 'queued'; detail: string; at?: Source; artifact?: { label: string; meta: string } }

/** An action an agent wants to take that needs you first. Approving or declining is the only way it moves. */
export interface Decision {
  id: string;
  missionId: string;
  /** What happens on approve, as a control label ("Approve merge"). */
  action: string;
  title: string;
  why: string;
  /** Can it be taken back, and how. */
  reversible: string;
  source: Source;
  /** What it changes, what it costs, and what happens if you say no. Shown in the decision sheet. */
  touches?: string;
  cost?: string;
  ifNot?: string;
  evidence?: { kind: string; label: string }[];
}

export interface Org {
  teams: Team[];
  agents: Agent[];
  missions: Mission[];
  decisions: Decision[];
  /** Atlas's last report. Null until one has arrived. */
  lastReport: Source | null;
  demo: boolean;
}

export interface HoldingSource { load(now: number): Org }

/* ---------- Board ---------- */

export interface Board { decisions: number; running: number; blocked: number; empty: boolean }

export function board(org: Org): Board {
  const count = (s: MissionState) => org.missions.filter(m => m.state === s).length;
  return { decisions: org.decisions.length, running: count('running'), blocked: count('blocked') + count('failed'), empty: org.agents.length === 0 };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The three lines at the top. Each part is a count of real records; zero lines are dropped, and all-zero says so. */
export function boardLines(b: Board): { lead: string; rest: string; tone: 'needs' | 'plain' | 'blocked' }[] {
  const lines: { lead: string; rest: string; tone: 'needs' | 'plain' | 'blocked' }[] = [];
  if (b.decisions) lines.push({ lead: plural(b.decisions, 'decision', 'decisions'), rest: b.decisions === 1 ? ' needs you.' : ' need you.', tone: 'needs' });
  if (b.running) lines.push({ lead: plural(b.running, 'mission', 'missions'), rest: ' running.', tone: 'plain' });
  if (b.blocked) lines.push({ lead: String(b.blocked), rest: ' blocked.', tone: 'blocked' });
  if (!lines.length) lines.push({ lead: 'Nothing', rest: ' needs you.', tone: 'plain' });
  return lines;
}

/* ---------- Teams ---------- */

export type Mark = 'running' | 'needs' | 'queued' | 'blocked';

export interface TeamRow {
  team: Team;
  lead: Agent | undefined;
  /** One mark per open mission: dots for running, a diamond for needs you, a ring for queued, a cross for blocked. */
  marks: Mark[];
  line: string;
  tone: 'plain' | 'blocked' | 'idle';
}

const MARK_ORDER: Record<Mark, number> = { running: 0, queued: 1, needs: 2, blocked: 3 };

export function teamRows(org: Org): TeamRow[] {
  return org.teams.map(team => {
    const lead = org.agents.find(a => a.id === team.leadId);
    const missions = org.missions.filter(m => m.teamId === team.id);
    const waiting = new Set(org.decisions.map(d => d.missionId));
    const marks: Mark[] = [];
    for (const m of missions) {
      if (waiting.has(m.id) || m.state === 'awaiting') marks.push('needs');
      else if (m.state === 'running') marks.push('running');
      else if (m.state === 'queued' || m.state === 'proposed') marks.push('queued');
      else if (m.state === 'blocked' || m.state === 'failed') marks.push('blocked');
    }
    marks.sort((a, b) => MARK_ORDER[a] - MARK_ORDER[b]);
    const blocked = missions.find(m => m.state === 'blocked' || m.state === 'failed');
    if (blocked) return { team, lead, marks, line: `${STATE_LABEL[blocked.state]}: ${blocked.blocker ?? 'no reason given'}`, tone: 'blocked' };
    const live = missions.find(m => m.state === 'running' || m.state === 'awaiting');
    if (live) return { team, lead, marks, line: live.report?.text ?? `${live.title} · no report yet`, tone: 'plain' };
    const queued = missions.find(m => m.state === 'queued' || m.state === 'proposed');
    if (queued) return { team, lead, marks, line: `${STATE_LABEL[queued.state]}: ${queued.title}`, tone: 'plain' };
    return { team, lead, marks, line: 'Nothing assigned', tone: 'idle' };
  });
}

export function teamAgents(org: Org, team: Team): Agent[] {
  return team.agentIds.map(id => org.agents.find(a => a.id === id)).filter((a): a is Agent => !!a);
}

/** Missions finished since `since`, newest first. Only completed ones; cancelled and failed are not "shipped". */
export function shipped(org: Org, since: number): Mission[] {
  return org.missions.filter(m => m.state === 'completed' && m.doneAt != null && m.doneAt >= since).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
}

/* ---------- Deciding ---------- */

/**
 * Approve or decline one decision. Approving moves its mission from awaiting to queued (the agent picks it up
 * on its next report; nothing here pretends it already ran). Declining cancels the mission. The returned
 * `undo` is the org exactly as it was.
 */
export function decide(org: Org, decisionId: string, verdict: 'approved' | 'declined', now?: number): { org: Org; undo: Org; decision: Decision } | null {
  const decision = org.decisions.find(d => d.id === decisionId);
  if (!decision) return null;
  const close = (m: Mission): Mission => (verdict === 'approved'
    ? { ...m, state: 'queued', verdict }
    : { ...m, state: 'cancelled', verdict, ...(now != null ? { doneAt: now } : {}) });
  return {
    decision,
    undo: org,
    org: {
      ...org,
      decisions: org.decisions.filter(d => d.id !== decisionId),
      missions: org.missions.map(m => (m.id === decision.missionId ? close(m) : m)),
    },
  };
}

/** Cancel an open mission. Any decision waiting on it goes with it. Undo is the org as it was. */
export function cancelMission(org: Org, missionId: string, now: number): { org: Org; undo: Org } | null {
  const m = org.missions.find(x => x.id === missionId);
  if (!m || m.state === 'completed' || m.state === 'cancelled') return null;
  return {
    undo: org,
    org: {
      ...org,
      decisions: org.decisions.filter(d => d.missionId !== missionId),
      missions: org.missions.map(x => (x.id === missionId ? { ...x, state: 'cancelled', doneAt: now } : x)),
    },
  };
}

/** Set how one agent may do one thing. Takes effect on its next step, not work already done. */
export function setPermission(org: Org, agentId: string, permissionId: string, level: Level): Org {
  return { ...org, agents: org.agents.map(a => (a.id !== agentId ? a : { ...a, permissions: a.permissions?.map(p => (p.id === permissionId ? { ...p, level } : p)) })) };
}

/** Step the per-mission spend limit by $1 under $10 and $5 above; at least $1. */
export function stepSpend(limit: number, dir: -1 | 1): number {
  const step = (dir > 0 ? limit >= 10 : limit > 10) ? 5 : 1;
  return Math.max(1, Math.min(200, limit + dir * step));
}

/** What an agent does alone and what it asks first, as two short lists for its profile. */
export function permissionSummary(agent: Agent): { alone: string[]; ask: string[] } {
  const ps = agent.permissions ?? [];
  return { alone: ps.filter(p => p.level === 'alone').map(p => p.label), ask: ps.filter(p => p.level === 'ask').map(p => p.label) };
}

/* ---------- Agents and missions ---------- */

export type AgentStatus = Mark | 'idle' | 'offline';

/** One status per agent, the most urgent of its open missions. An agent that isn't connected is offline, never "idle". */
export function agentStatus(org: Org, agentId: string): AgentStatus {
  const agent = org.agents.find(a => a.id === agentId);
  if (!agent?.connected) return 'offline';
  const waiting = new Set(org.decisions.map(d => d.missionId));
  const mine = org.missions.filter(m => m.agentId === agentId);
  if (mine.some(m => m.state === 'blocked' || m.state === 'failed')) return 'blocked';
  if (mine.some(m => waiting.has(m.id) || m.state === 'awaiting')) return 'needs';
  if (mine.some(m => m.state === 'running')) return 'running';
  if (mine.some(m => m.state === 'queued' || m.state === 'proposed')) return 'queued';
  return 'idle';
}

/** The mission an agent is on now: running first, then waiting on you, blocked, queued. */
export function currentMission(org: Org, agentId: string): Mission | undefined {
  const order: MissionState[] = ['running', 'awaiting', 'blocked', 'failed', 'queued', 'proposed'];
  const mine = org.missions.filter(m => m.agentId === agentId && order.includes(m.state));
  return mine.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))[0];
}

/** "Step 3 of 4", counted from the plan. Null when there is no plan to count. */
export function stepLine(m: Mission): string | null {
  if (!m.steps?.length) return null;
  const at = m.steps.findIndex(s => s.state !== 'done');
  return at < 0 ? `All ${m.steps.length} steps done` : `Step ${at + 1} of ${m.steps.length}`;
}

/** A team's open missions in words: "2 running · 1 needs you". */
export function teamCounts(row: TeamRow): string {
  const n = (m: Mark) => row.marks.filter(x => x === m).length;
  const parts = ([['running', 'running'], ['needs', 'needs you'], ['queued', 'queued'], ['blocked', 'blocked']] as const)
    .filter(([m]) => n(m)).map(([m, w]) => `${n(m)} ${w}`);
  return parts.join(' · ') || 'Idle · nothing assigned';
}

/* ---------- History ---------- */

/** Closed missions (shipped, declined, cancelled) since `since`, newest first, optionally for one team. */
export function history(org: Org, since: number, teamId?: string): Mission[] {
  return org.missions
    .filter(m => (m.state === 'completed' || m.state === 'cancelled') && m.doneAt != null && m.doneAt >= since && (!teamId || m.teamId === teamId))
    .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
}

/** "6 shipped · 1 declined · 1 cancelled", counting only what is in the list. */
export function historySummary(list: Mission[]): string {
  const shippedN = list.filter(m => m.state === 'completed').length;
  const declined = list.filter(m => m.state === 'cancelled' && m.verdict === 'declined').length;
  const cancelled = list.filter(m => m.state === 'cancelled' && m.verdict !== 'declined').length;
  return [`${shippedN} shipped`, declined ? `${declined} declined` : '', cancelled ? `${cancelled} cancelled` : ''].filter(Boolean).join(' · ');
}

/** Group by age: this week, last week, earlier. */
export function historyGroups(list: Mission[], now: number): { title: string; items: Mission[] }[] {
  const age = (m: Mission) => (now - (m.doneAt ?? now)) / D;
  const groups = [
    { title: 'This week', items: list.filter(m => age(m) < 7) },
    { title: 'Last week', items: list.filter(m => age(m) >= 7 && age(m) < 14) },
    { title: 'Earlier', items: list.filter(m => age(m) >= 14) },
  ];
  return groups.filter(g => g.items.length);
}

/** Rename an agent. Names are yours to choose; empty or whitespace keeps the old one. */
export function renameAgent(org: Org, agentId: string, name: string): Org {
  const clean = name.trim().slice(0, 24);
  if (!clean) return org;
  return { ...org, agents: org.agents.map(a => (a.id === agentId ? { ...a, name: clean } : a)) };
}

/* ---------- Demo ---------- */

const H = 3_600_000;
const D = 24 * H;

/** The demo org: 5 teams, 9 agents. Every line is labelled demo data on screen. */
export const demoSource: HoldingSource = {
  load(now) {
    const atlas = { label: 'Atlas', at: now - 1.3 * H };
    const agents: Agent[] = [
      {
        id: 'forge', name: 'Forge', role: 'Lead engineer', runsOn: 'Claude Code on the workstation', connected: true,
        does: 'Builds and fixes Parabolic. Opens pull requests; never merges or ships without you.',
        tools: [{ name: 'Claude Code', detail: 'Writes code · on the workstation' }, { name: 'Codex', detail: 'Reviews pull requests' }, { name: 'GitHub', detail: 'parabolic repo only' }],
        permissions: [
          { id: 'commit', group: 'GitHub · parabolic repo', label: 'Branches and commits', level: 'alone' },
          { id: 'pr', group: 'GitHub · parabolic repo', label: 'Open pull requests', level: 'alone' },
          { id: 'merge', group: 'GitHub · parabolic repo', label: 'Merge into main', level: 'ask' },
          { id: 'delete', group: 'GitHub · parabolic repo', label: 'Delete branches', level: 'never' },
          { id: 'tests', group: 'Workstation · your Linux machine', label: 'Run tests and builds', level: 'alone' },
          { id: 'deps', group: 'Workstation · your Linux machine', label: 'Add a dependency', level: 'ask' },
        ],
        spendLimit: 5,
      },
      { id: 'sentry', name: 'Sentry', role: 'Reviewer', runsOn: 'Codex', connected: true },
      {
        id: 'noir', name: 'Noir', role: 'Designer', runsOn: 'Paper', connected: true,
        does: 'Designs screens in Paper. Shares nothing outside the file without you.',
        tools: [{ name: 'Paper', detail: 'Parabolic App file' }],
        permissions: [
          { id: 'edit', group: 'Paper · Parabolic App', label: 'Add and edit artboards', level: 'alone' },
          { id: 'share', group: 'Paper · Parabolic App', label: 'Share a link', level: 'ask' },
          { id: 'delete', group: 'Paper · Parabolic App', label: 'Delete artboards', level: 'never' },
        ],
        spendLimit: 3,
      },
      { id: 'radar', name: 'Radar', role: 'Analyst', runsOn: 'Gemini', connected: true },
      { id: 'scout', name: 'Scout', role: 'Researcher', runsOn: 'Grok', connected: true },
      { id: 'ledger', name: 'Ledger', role: 'Bookkeeper', runsOn: 'Claude · read-only Gmail', connected: true },
      { id: 'concierge', name: 'Concierge', role: 'Errands', runsOn: 'Grok Bot', connected: true },
      { id: 'courier', name: 'Courier', role: 'Bookings', runsOn: 'Not connected', connected: false },
      { id: 'atlas', name: 'Atlas', role: 'Chief of staff', runsOn: 'Hermes', connected: true },
    ];
    const teams: Team[] = [
      { id: 'eng', name: 'Engineering', leadId: 'forge', agentIds: ['forge', 'sentry'] },
      { id: 'design', name: 'Design', leadId: 'noir', agentIds: ['noir'] },
      { id: 'research', name: 'Research', leadId: 'radar', agentIds: ['radar', 'scout'] },
      { id: 'finance', name: 'Finance', leadId: 'ledger', agentIds: ['ledger'] },
      { id: 'ops', name: 'Personal ops', leadId: 'concierge', agentIds: ['concierge', 'courier'] },
    ];
    const src = (label: string, ago: number): Source => ({ label, at: now - ago });
    const missions: Mission[] = [
      {
        id: 'm-export', title: 'Ship an export screen people trust', teamId: 'eng', agentId: 'forge', state: 'running',
        report: { text: 'Building the export screen on the workstation', source: src('Forge', 0.4 * H) },
        doneWhen: 'export works offline, shows what it contains, and you have tried it on the Pixel.',
        spend: '$1.80 used, as reported by Claude Code',
        steps: [
          { title: 'Plan approved by you', state: 'done', detail: '4 steps, scope: export screen only', at: src('You', 1.6 * D) },
          { title: 'Screen built, tests pass', state: 'done', detail: 'Claude Code on the workstation', at: src('Forge', 0.1 * D), artifact: { label: 'Branch export-screen', meta: '9 files' } },
          { title: 'Checking the file against the privacy rules', state: 'running', detail: 'Started', at: src('Forge', 0.4 * H) },
          { title: 'You try it on the Pixel', state: 'queued', detail: 'Only you can close this step' },
        ],
      },
      { id: 'm-review', title: 'Review the export screen', teamId: 'eng', agentId: 'sentry', state: 'running', report: { text: 'Reviewing the first commits', source: src('Sentry', 0.6 * H) } },
      { id: 'm-merge', title: 'Merge the onboarding prototype', teamId: 'eng', agentId: 'forge', state: 'awaiting' },
      { id: 'm-onboarding', title: 'Onboarding v3', teamId: 'design', agentId: 'noir', state: 'running', report: { text: 'Onboarding v3 ready for your review', source: src('Noir', 2 * H) } },
      { id: 'm-pricing', title: 'Publish onboarding v3 to the team', teamId: 'design', agentId: 'noir', state: 'awaiting' },
      { id: 'm-scan', title: 'Competitor scan', teamId: 'research', agentId: 'radar', state: 'running', report: { text: 'Competitor scan, 3 of 5 sources read', source: src('Radar', 1 * H) } },
      { id: 'm-digest', title: 'Weekly digest', teamId: 'research', agentId: 'scout', state: 'queued' },
      { id: 'm-books', title: 'Reconcile October', teamId: 'finance', agentId: 'ledger', state: 'blocked', blocker: 'needs read access to the bank export' },
      { id: 'm-copy', title: 'Pricing page copy, three options', teamId: 'design', agentId: 'noir', state: 'completed', verdict: 'approved', doneAt: now - 1 * D, output: 'Doc in Paper' },
      { id: 'm-rotation', title: 'Fix the week view on rotation', teamId: 'eng', agentId: 'forge', state: 'completed', verdict: 'approved', doneAt: now - 2 * D, output: 'Pull request #212 · merged by you' },
      { id: 'm-playful', title: 'Rewrite onboarding in a playful voice', teamId: 'design', agentId: 'noir', state: 'cancelled', verdict: 'declined', note: 'too cute for a health app', doneAt: now - 2.2 * D },
      { id: 'm-planners', title: 'Competitor scan: 5 planners compared', teamId: 'research', agentId: 'radar', state: 'completed', verdict: 'approved', doneAt: now - 8 * D, output: 'Doc, 12 sources' },
      { id: 'm-expenses', title: 'September expenses filed', teamId: 'finance', agentId: 'ledger', state: 'completed', doneAt: now - 9 * D, output: 'Sheet · you sent it yourself' },
      { id: 'm-dentist', title: 'Dentist appointment booked', teamId: 'ops', agentId: 'concierge', state: 'completed', doneAt: now - 11 * D, output: 'Prepared · you confirmed the booking' },
    ];
    const decisions: Decision[] = [
      {
        id: 'd-merge', missionId: 'm-merge', action: 'Approve merge', title: 'Merge the onboarding prototype into main',
        why: 'Design approved it yesterday. Tests pass.', reversible: 'Reversible: one revert, no user data touched.', source: src('Forge', 0.5 * H),
        touches: 'parabolic repo, main branch. 14 files. No user data, no settings.',
        cost: 'None to merge. The run so far used $1.80, as reported by Claude Code.',
        ifNot: 'The branch stays open. Forge waits for your note.',
        evidence: [{ kind: 'GitHub', label: 'Pull request #214' }, { kind: 'CI', label: 'Tests pass' }],
      },
      {
        id: 'd-publish', missionId: 'm-pricing', action: 'Approve sharing', title: 'Share onboarding v3 with the team',
        why: 'Noir finished the flow and wants feedback.', reversible: 'Sends a link. Can be unshared, but people may have seen it.', source: src('Noir', 2 * H),
        touches: 'One Paper link, view only.', cost: 'None.', ifNot: 'The file stays private. Noir keeps iterating.',
        evidence: [{ kind: 'Paper', label: 'Onboarding v3' }],
      },
    ];
    return { teams, agents, missions, decisions, lastReport: atlas, demo: true };
  },
};
