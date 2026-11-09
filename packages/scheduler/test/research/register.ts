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

/* ---------- Tags on constants ---------- */

export interface ConstantTag { constant: string; line: number; ids: string[] }

export const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

const tagIds = (text: string): string[] => {
  const m = /research:\s*([a-z0-9_.]+(?:\s*,\s*[a-z0-9_.]+)*)/.exec(text);
  return m?.[1] ? m[1].split(',').map(s => s.trim()) : [];
};

/** Every `export const UPPER_CASE` and the research ids tagged on its line or in the comment block directly above it. */
export function findTags(source: string): ConstantTag[] {
  const lines = source.split('\n');
  const out: ConstantTag[] = [];
  lines.forEach((text, i) => {
    const m = /^export const ([A-Z][A-Z0-9_]*)\b/.exec(text);
    if (!m?.[1]) return;
    const ids = [...tagIds(text.slice(text.indexOf('//') >= 0 ? text.indexOf('//') : text.length))];
    // Walk up through a contiguous comment block: `//` lines, or one `/** … */` block.
    let j = i - 1;
    const above = lines[j]?.trim() ?? '';
    const isCommentLine = (l: string) => /^(\/\*|\*)/.test(l.trim());
    if (above.endsWith('*/') && isCommentLine(above)) {
      // Only lines that are wholly comment belong to the block; stop at any code line.
      while (j >= 0 && isCommentLine(lines[j] ?? '')) {
        const l = lines[j] ?? '';
        ids.push(...tagIds(l));
        if (l.trim().startsWith('/*')) break;
        j--;
      }
    } else {
      while (j >= 0 && (lines[j] ?? '').trim().startsWith('//')) { ids.push(...tagIds(lines[j] ?? '')); j--; }
    }
    out.push({ constant: m[1], line: i + 1, ids });
  });
  return out;
}

const listTs = (dir: string): string[] => {
  try {
    return readdirSync(REPO_ROOT + dir, { withFileTypes: true }).flatMap(d =>
      d.isDirectory() ? listTs(`${dir}/${d.name}`) : d.name.endsWith('.ts') ? [`${dir}/${d.name}`] : []);
  } catch {
    return []; // the folder does not exist yet
  }
};

/** Source files whose exported constants must carry research tags (spec section 4.2). */
export const TAGGED_SOURCES: string[] = [
  'packages/scheduler/src/capacity.ts',
  'packages/scheduler/src/links.ts',
  'packages/scheduler/src/calibration.ts',
  ...listTs('packages/scheduler/src/signals'),
  ...listTs('packages/scheduler/src/readiness'),
];
