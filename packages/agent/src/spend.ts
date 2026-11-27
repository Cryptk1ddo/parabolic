/**
 * Spend accounting for agent runs (PAR-140): list prices for common models, local-month totals from the append-only
 * agent event log, and the monthly limit check. Pure: callers pass `now` and an explicit IANA zone (hard rule 2).
 */
import { toWall, type AgentEvent, type Instant } from '@parabolic/shared';
import type { RouterConfig } from './router';

/** Default monthly safety cap in USD. The person can change it or turn it off in Assistant settings. */
export const DEFAULT_MONTHLY_LIMIT_USD = 5;

/** Presets offered in the UI; `null` turns the limit off. */
export const MONTHLY_LIMIT_OPTIONS: readonly (number | null)[] = [1, 5, 20, null];

/**
 * List prices in USD per million tokens, for the spend estimate only. Models not listed here (for example a local
 * model or a custom Hermes profile name) price at $0 and are counted as unpriced replies rather than guessed.
 */
export const DEFAULT_PRICE_PER_MTOK: RouterConfig['pricePerMTok'] = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-opus-4-6': { input: 5, output: 25 },
  'claude-opus-4-5': { input: 5, output: 25 },
  'claude-opus-4-1': { input: 15, output: 75 },
  'claude-opus-4': { input: 15, output: 75 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-sonnet-4-5': { input: 3, output: 15 },
  'claude-sonnet-4': { input: 3, output: 15 },
  'claude-3-5-sonnet': { input: 3, output: 15 },
  'claude-haiku-4-5': { input: 1, output: 5 },
  'claude-3-5-haiku': { input: 0.8, output: 4 },
  'gpt-5': { input: 1.25, output: 10 },
  'gpt-5-mini': { input: 0.25, output: 2 },
  'gpt-4o': { input: 2.5, output: 10 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
};

const DATE_OR_TAG_SUFFIX = /(?:-\d{8}|-\d{4}-\d{2}-\d{2}|@\d{8}|-latest|:\d+)$/;

const own = (table: RouterConfig['pricePerMTok'], key: string) =>
  (Object.hasOwn(table, key) ? table[key] : undefined);

/**
 * Looks up a model's price per million tokens. Tries an exact match first, then strips a provider prefix
 * (`anthropic/...`), normalizes dot versions (`4.5` -> `4-5`), and strips trailing release/tag suffixes
 * (`-20250929`, `-2024-08-06`, `@20250929`, `-latest`, `:0`). Unknown models return undefined.
 */
export function priceFor(
  model: string,
  pricePerMTok: RouterConfig['pricePerMTok'],
): { input: number; output: number } | undefined {
  const direct = own(pricePerMTok, model);
  if (direct) return direct;
  const trimmed = model.trim().toLowerCase();
  if (!trimmed) return undefined;
  const bare = trimmed.includes('/') ? trimmed.slice(trimmed.lastIndexOf('/') + 1) : trimmed;
  const normalized = bare.replace(/\./g, '-');
  for (const candidate of [bare, normalized]) {
    const hit = own(pricePerMTok, candidate);
    if (hit) return hit;
    const stripped = candidate.replace(DATE_OR_TAG_SUFFIX, '');
    if (stripped !== candidate) {
      const hitStripped = own(pricePerMTok, stripped);
      if (hitStripped) return hitStripped;
    }
  }
  return undefined;
}

export interface MonthlySpend {
  /** Local calendar month as 'YYYY-MM', in the person's zone. */
  month: string;
  /** Estimated cost across priced replies in this local month, in USD. */
  usd: number;
  inputTokens: number;
  outputTokens: number;
  /** Number of provider replies recorded in this local month. */
  replies: number;
  /** Replies that reported tokens but priced at $0 (model not in the price table). */
  unpricedReplies: number;
}

/** Sums agent usage and estimated USD spend for the local calendar month containing `now`. */
export function monthlySpend(events: readonly AgentEvent[], now: Instant, timeZone: string): MonthlySpend {
  const w = toWall(now, timeZone);
  const month = `${w.year}-${String(w.month).padStart(2, '0')}`;
  let usd = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let replies = 0;
  let unpricedReplies = 0;
  for (const e of events) {
    if (e.type !== 'run.reply') continue;
    const ew = toWall(e.at, timeZone);
    if (ew.year !== w.year || ew.month !== w.month) continue;
    replies += 1;
    const inp = Number.isFinite(e.usage.inputTokens) && e.usage.inputTokens > 0 ? e.usage.inputTokens : 0;
    const out = Number.isFinite(e.usage.outputTokens) && e.usage.outputTokens > 0 ? e.usage.outputTokens : 0;
    const cost = Number.isFinite(e.costUsd) && e.costUsd > 0 ? e.costUsd : 0;
    inputTokens += inp;
    outputTokens += out;
    usd += cost;
    if (cost === 0 && inp + out > 0) unpricedReplies += 1;
  }
  return { month, usd, inputTokens, outputTokens, replies, unpricedReplies };
}

/** Whether monthly spend has reached or exceeded the configured limit. `null` means no limit. */
export function isOverMonthlyLimit(spentUsd: number, limitUsd: number | null): boolean {
  return limitUsd !== null && Number.isFinite(limitUsd) && spentUsd >= limitUsd;
}

/** Formats a USD amount plainly: `$0.00`, `<$0.01` for sub-cent non-zero spend, or floored cents (`$4.99` for 4.996). */
export function formatUsd(usd: number): string {
  const v = Number.isFinite(usd) && usd > 0 ? usd : 0;
  if (v > 0 && v < 0.01) return '<$0.01';
  const cents = Math.floor(v * 100 + 1e-9) / 100;
  return `$${cents.toFixed(2)}`;
}
