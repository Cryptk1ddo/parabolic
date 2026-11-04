/**
 * Test-only reader for the research register in docs/research/. Every capacity constant points to an entry
 * here, and every entry says where its number comes from and whether a person has checked that source.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export type Tier = 'research' | 'heuristic' | 'hypothesis';
export interface RegisterEntry { id: string; file: string; tier: Tier; fields: Record<string, string>; verified: boolean }

const TIERS: readonly string[] = ['research', 'heuristic', 'hypothesis'];
const REQUIRED = ['Tier', 'Claim', 'Sets', 'Source', 'How we apply it', 'Verified'];
const ID = /^[a-z]+\.[a-z0-9_]+$/;

export const REGISTER_DIR = fileURLToPath(new URL('../../../../docs/research/', import.meta.url));

export function parseRegister(files: { name: string; text: string }[]): { entries: RegisterEntry[]; errors: string[] } {
  const errors: string[] = [];
  const raw: { id: string; file: string; fields: Record<string, string> }[] = [];
  for (const { name, text } of files) {
    let cur: (typeof raw)[number] | null = null;
    for (const line of text.split('\n')) {
      const heading = /^## (.+?)\s*$/.exec(line);
      if (heading?.[1] != null) {
        cur = { id: heading[1], file: name, fields: {} };
        raw.push(cur);
        continue;
      }
      if (/^#\s/.test(line)) { cur = null; continue; }
      const field = /^- ([^:]+):\s*(.*)$/.exec(line);
      if (cur && field?.[1] != null) cur.fields[field[1].trim()] = (field[2] ?? '').trim();
    }
  }

  const firstFile = new Map<string, string>();
  for (const r of raw) {
    const seen = firstFile.get(r.id);
    if (seen != null) errors.push(`${r.id}: defined in both ${seen} and ${r.file}`);
    else firstFile.set(r.id, r.file);
  }

  const entries: RegisterEntry[] = [];
  for (const r of raw) {
    if (!ID.test(r.id)) errors.push(`${r.file}: malformed id "${r.id}"`);
    for (const key of REQUIRED) if (!r.fields[key]) errors.push(`${r.id}: missing "${key}"`);
    const tier = r.fields.Tier ?? '';
    if (tier && !TIERS.includes(tier)) errors.push(`${r.id}: unknown tier "${tier}"`);
    const verified = r.fields.Verified ?? '';
    if (verified && verified !== 'yes' && verified !== 'no') errors.push(`${r.id}: Verified must be yes or no, not "${verified}"`);
    if (tier === 'heuristic' && r.fields.Source && r.fields.Source !== 'heuristic') errors.push(`${r.id}: a heuristic's Source is "heuristic"`);
    if (tier === 'hypothesis') {
      const view = r.fields['Mainstream view'];
      if (!view) errors.push(`${r.id}: a hypothesis needs a "Mainstream view"`);
      else if (view !== 'none' && !firstFile.has(view)) errors.push(`${r.id}: Mainstream view names unknown entry "${view}"`);
    }
    if (TIERS.includes(tier)) entries.push({ id: r.id, file: r.file, tier: tier as Tier, fields: r.fields, verified: verified === 'yes' });
  }
  return { entries, errors };
}

export function loadRegister(): { entries: RegisterEntry[]; errors: string[] } {
  const files = readdirSync(REGISTER_DIR)
    .filter(f => f.endsWith('.md') && f !== 'README.md')
    .sort()
    .map(name => ({ name, text: readFileSync(REGISTER_DIR + name, 'utf8') }));
  return parseRegister(files);
}
