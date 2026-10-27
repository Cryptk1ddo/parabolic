/**
 * What finishing onboarding adds to the user's data. Pure, so the store stays a thin wrapper
 * and the rules (no duplicates, first task lands in the first chosen area) are testable.
 */
import type { Id, Instant, Project, Task } from '@parabolic/shared';

export const AREA_SUGGESTIONS = ['Work project', 'Learning', 'Fitness', 'Writing', 'Home and life', 'Money'] as const;
export const MAX_AREAS = 6;

export const areaId = (name: string): Id => `area-${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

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
  const projects = chosen.map<Project>(name => ({ id: areaId(name), name, goal: '' }));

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
