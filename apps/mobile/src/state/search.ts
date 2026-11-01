/**
 * In-app search over tasks, calendar events, settings, screens and one action.
 * Pure: the screen passes in what exists, this returns grouped, ranked hits with the matched span.
 */
import { WEEKDAY_SHORT, formatHM, toWall, type FixedEvent, type Instant, type Project, type Task } from '@parabolic/shared';

export type Scope = 'all' | 'tasks' | 'events' | 'settings' | 'screens';
export type Group = 'tasks' | 'events' | 'screens' | 'settings' | 'actions';
export const GROUP_ORDER: Group[] = ['tasks', 'events', 'screens', 'settings', 'actions'];
export const GROUP_LABEL: Record<Group, string> = { tasks: 'Tasks', events: 'Calendar', screens: 'Screens', settings: 'Settings', actions: 'Actions' };

export type Target =
  | { kind: 'route'; href: string }
  | { kind: 'page'; page: 0 | 1 | 2 }
  | { kind: 'day'; day: Instant };

export interface Hit {
  id: string;
  group: Group;
  title: string;
  subtitle: string;
  trailing?: string;
  /** [start, end) of the match in `title`, or null when only a keyword matched. */
  match: [number, number] | null;
  target: Target;
}

export const SCREENS: { title: string; subtitle: string; keywords: string; target: Target }[] = [
  { title: 'Home', subtitle: 'Your day at a glance', keywords: 'brief today', target: { kind: 'page', page: 1 } },
  { title: 'Timeline', subtitle: 'Your day, hour by hour', keywords: 'day schedule calendar energy', target: { kind: 'page', page: 2 } },
  { title: 'Insights', subtitle: 'Performance and recovery', keywords: 'stats capacity readiness', target: { kind: 'page', page: 0 } },
  { title: 'Next actions', subtitle: 'Ranked for your energy and calendar', keywords: 'feed activity suggestions', target: { kind: 'route', href: '/feed' } },
  { title: 'Profile', subtitle: 'You, objectives, health, settings', keywords: 'you account', target: { kind: 'route', href: '/you' } },
  { title: 'Objectives', subtitle: 'Projects and goals', keywords: 'projects goals', target: { kind: 'route', href: '/objectives' } },
  { title: 'Health intelligence', subtitle: 'Capacity, baselines, adapt to signals', keywords: 'sleep hrv heart wearable', target: { kind: 'route', href: '/health' } },
];

export interface SettingItem { title: string; subtitle: string; keywords: string; href: string; value?: (s: { workdayStart: number; workdayEnd: number; minWindowMin: number; timeZone: string }) => string }
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const SETTINGS: SettingItem[] = [
  { title: 'Day starts', subtitle: 'Settings → Workday', keywords: 'workday morning hours', href: '/settings', value: s => hhmm(s.workdayStart) },
  { title: 'Day ends', subtitle: 'Settings → Workday', keywords: 'workday evening hours', href: '/settings', value: s => hhmm(s.workdayEnd) },
  { title: 'Shortest opening', subtitle: 'Settings → Workday', keywords: 'gap window minimum', href: '/settings', value: s => `${s.minWindowMin} min` },
  { title: 'Time zone', subtitle: 'Settings · follows your phone', keywords: 'clock region', href: '/settings', value: s => s.timeZone },
  { title: 'Export my data', subtitle: 'Profile → Your data', keywords: 'export download backup json privacy', href: '/data' },
  { title: 'Delete everything', subtitle: 'Profile → Your data', keywords: 'delete erase remove reset privacy account', href: '/data' },
  { title: 'Health Connect', subtitle: 'Profile → Health', keywords: 'health sleep hrv heart rate steps oura wearable connect', href: '/health-connect' },
  { title: 'Calendars', subtitle: 'Profile → Calendars', keywords: 'calendar google events permission meetings', href: '/calendars' },
  { title: 'Demo clock', subtitle: 'Settings → Developer', keywords: 'time simulate', href: '/settings' },
  { title: 'Demo data', subtitle: 'Settings → Developer', keywords: 'typical rested short sleep no device', href: '/settings' },
  { title: 'Adapt to health signals', subtitle: 'Health intelligence', keywords: 'wearable sleep hrv', href: '/health' },
  { title: 'Replay setup', subtitle: 'Settings', keywords: 'onboarding intro welcome', href: '/settings' },
];

const norm = (s: string) => s.toLowerCase();

/** 0 = starts the title, 1 = starts a word, 2 = inside, 3 = keyword only, null = no match. */
function rank(q: string, title: string, keywords = ''): { score: number; match: [number, number] | null } | null {
  const t = norm(title);
  const i = t.indexOf(q);
  if (i === 0) return { score: 0, match: [0, q.length] };
  if (i > 0) return { score: t[i - 1] === ' ' || t[i - 1] === '·' ? 1 : 2, match: [i, i + q.length] };
  if (norm(keywords).includes(q)) return { score: 3, match: null };
  return null;
}

const byScore = (a: { score: number; hit: Hit }, b: { score: number; hit: Hit }) => a.score - b.score || a.hit.title.localeCompare(b.hit.title);

export function searchAll(raw: string, scope: Scope, data: {
  tasks: Task[]; projects: Project[]; events: FixedEvent[]; now: Instant; tz: string;
  settings: { workdayStart: number; workdayEnd: number; minWindowMin: number; timeZone: string };
}, perGroup = 5): Hit[] {
  const q = norm(raw.trim());
  if (q.length < 1) return [];
  const want = (g: Group) => scope === 'all' || scope === g;
  const out: { score: number; hit: Hit }[][] = GROUP_ORDER.map(() => []);
  const push = (g: Group, score: number, hit: Hit) => out[GROUP_ORDER.indexOf(g)]!.push({ score, hit });

  if (want('tasks')) {
    for (const t of data.tasks) {
      if (t.status === 'archived') continue;
      const r = rank(q, t.title, data.projects.find(p => p.id === t.projectId)?.name);
      if (r) push('tasks', r.score, { id: `t:${t.id}`, group: 'tasks', title: t.title, subtitle: `${data.projects.find(p => p.id === t.projectId)?.name ?? 'Task'}${t.status === 'done' ? ' · done' : ''}`, trailing: `${t.estimateMin} min`, match: r.match, target: { kind: 'route', href: `/task/${t.id}` } });
    }
  }
  if (want('events')) {
    for (const e of data.events) {
      const r = rank(q, e.title);
      if (!r) continue;
      const w = toWall(e.start, data.tz);
      push('events', r.score, { id: `e:${e.id}`, group: 'events', title: e.title, subtitle: `${WEEKDAY_SHORT[w.weekday]} ${w.day} · ${formatHM(e.start, data.tz)} – ${formatHM(e.end, data.tz)}`, match: r.match, target: { kind: 'day', day: e.start } });
    }
  }
  if (want('screens')) {
    for (const s of SCREENS) {
      const r = rank(q, s.title, s.keywords);
      if (r) push('screens', r.score, { id: `s:${s.title}`, group: 'screens', title: s.title, subtitle: s.subtitle, match: r.match, target: s.target });
    }
  }
  if (want('settings')) {
    for (const s of SETTINGS) {
      const r = rank(q, s.title, s.keywords);
      if (r) push('settings', r.score, { id: `g:${s.title}`, group: 'settings', title: s.title, subtitle: s.subtitle, trailing: s.value?.(data.settings), match: r.match, target: { kind: 'route', href: s.href } });
    }
  }
  if (scope === 'all' && raw.trim().length >= 2) {
    push('actions', 0, { id: 'a:add', group: 'actions', title: `Add “${raw.trim()}” as a task`, subtitle: 'Opens Capture', match: null, target: { kind: 'route', href: `/capture?title=${encodeURIComponent(raw.trim())}` } });
  }
  return out.flatMap(g => g.sort(byScore).slice(0, perGroup).map(x => x.hit));
}
