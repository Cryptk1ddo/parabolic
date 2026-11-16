/** A lookup, not a classifier: the first route whose provider is connected, unless the month's limit is reached. */
import type { JobId, ModelRequest, ModelUsage, ProviderId } from './ports';

export interface Route { provider: ProviderId; model: string; effort: ModelRequest['effort']; maxOutputTokens: number; timeoutMs: number }
export interface RouterConfig {
  /** Tried in order. */
  routes: Record<JobId, Route[]>;
  /** For the spend estimate only. USD per million tokens. */
  pricePerMTok: Record<string, { input: number; output: number }>;
  monthlyLimitUsd: number | null;
}

export function route(job: JobId, cfg: RouterConfig, connected: ProviderId[], spentUsd: number): { route: Route } | { blocked: 'no_provider' | 'over_limit' } {
  const found = cfg.routes[job].find(r => connected.includes(r.provider));
  if (!found) return { blocked: 'no_provider' };
  if (cfg.monthlyLimitUsd !== null && spentUsd >= cfg.monthlyLimitUsd) return { blocked: 'over_limit' };
  return { route: found };
}

/** Estimated cost of one call; 0 for a model with no listed price. */
export function costUsd(usage: ModelUsage, model: string, pricePerMTok: RouterConfig['pricePerMTok']): number {
  const p = pricePerMTok[model];
  if (!p) return 0;
  return (usage.inputTokens * p.input + usage.outputTokens * p.output) / 1_000_000;
}
