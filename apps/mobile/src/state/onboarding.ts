/**
 * Whether setup is due, and what finishing it adds to the user's data. Pure, so the store stays a thin wrapper
 * and the rules (no duplicates, first task lands in the first chosen area) are testable.
 */
import type { Id, Instant, Project, Task } from '@parabolic/shared';
import type { AppStore } from './store';

export const AREA_SUGGESTIONS = ['Work project', 'Learning', 'Fitness', 'Writing', 'Home and life', 'Money'] as const;
export const MAX_AREAS = 6;

export const areaId = (name: string): Id => `area-${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

/**
 * The id of a new objective: its slug, numbered when that is taken. A name with no Latin letters has an empty
 * slug, so two Cyrillic names would otherwise share one. The prefix keeps it from ever being `__proto__`.
 */
export function newProjectId(name: string, taken: ReadonlySet<Id>): Id {
  const slug = areaId(name).replace(/^area-$/, 'area');
  let id = slug;
  for (let n = 2; taken.has(id); n++) id = `${slug}-${n}`;
  return id;
}

/**
 * Setup is for a phone with nothing on it. Never before the saved data has loaded, and never while nothing can be
 * saved, where an empty store says nothing about the person.
 */
export function needsSetup(s: Pick<AppStore, 'onboarded' | 'tasks' | 'projects' | 'storage'>): boolean {
  return !s.onboarded && s.storage === 'encrypted' && s.tasks.length === 0 && s.projects.length === 0;
}

export interface OnboardingResult {
  projects: Project[];
  task?: Task;
}

export function buildOnboarding(now: Instant, existing: Project[], areas: string[], firstTask?: string): OnboardingResult {
  const seen = new Set(existing.map(p => p.name.trim().toLowerCase()));
  const chosen: string[] = [];
  for (const raw of areas) {
    const name = raw.trim().replace(/\s+/g, ' ');
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    chosen.push(name);
    if (chosen.length >= MAX_AREAS) break;
  }
  const taken = new Set(existing.map(p => p.id));
  const projects = chosen.map<Project>(name => {
    const id = newProjectId(name, taken);
    taken.add(id);
    return { id, name, goal: '' };
  });

  const title = firstTask?.trim() ?? '';
  const home = projects[0] ?? existing.find(p => p.name.trim().toLowerCase() === areas[0]?.trim().toLowerCase());
  if (title.length < 3 || !home) return { projects };
  const task: Task = {
    id: `onb-${now}`, title, projectId: home.id, importance: 70, urgency: 50, estimateMin: 45, baseEstimateMin: 45,
    demand: 'medium', kind: 'deep', dependsOn: [], status: 'todo', firstStep: 'Spend the first five minutes defining what “done” looks like.',
    contribution: 'Added when you set up Parabolic.', steps: [], skipCount: 0, createdAt: now, updatedAt: now,
  };
  return { projects, task };
}
