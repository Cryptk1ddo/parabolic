/**
 * Reads an exported Android bundle (`expo export --no-bytecode --source-maps`) and reports its size and module
 * count, whole and per package. Run with `npm run perf:bundle`.
 *
 * What runs at launch is not here: with inline requires it cannot be read from the code. `npm run perf:startup`
 * runs the same export and counts it.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const acorn = require('acorn');
const { SourceMapConsumer } = require('source-map');

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');
const dir = resolve(process.argv[2] ?? join(repo, 'apps/mobile/dist/perf'));
const jsDir = join(dir, '_expo/static/js/android');
const file = readdirSync(jsDir).find(f => f.endsWith('.js'));
if (!file) throw new Error(`no bundle in ${jsDir}`);
const code = readFileSync(join(jsDir, file), 'utf8');
const map = new SourceMapConsumer(JSON.parse(readFileSync(join(jsDir, `${file}.map`), 'utf8')));

const modules = new Map();
// One module per `__d(...)`. A module can span lines (a template string with line breaks), so lines are gathered
// until the next module starts.
const lines = code.split('\n');
const starts = lines.map((l, i) => (l.startsWith('__d(') || l.startsWith('__r(') || l.startsWith('//# ') ? i : -1)).filter(i => i >= 0);
starts.forEach((i, n) => {
  const first = lines[i];
  if (!first.startsWith('__d(')) return;
  const text = lines.slice(i, starts[n + 1] ?? lines.length).join('\n');
  const call = acorn.parse(text, { ecmaVersion: 'latest' }).body[0].expression;
  const id = call.arguments[1];
  // The source a little way into the module, past the wrapper Metro adds.
  let path = null;
  for (const column of [40, 80, 160, 400, 1200]) { const p = map.originalPositionFor({ line: i + 1, column: Math.min(column, first.length - 1) }); if (p.source) { path = p.source; break; } }
  modules.set(id.value, { bytes: text.length, path: path ?? '(unknown)' });
});

const rel = p => p.replace(/^.*?\/parabolic\//, '').replace(/^\/+/, '');
const isApp = m => /(^|\/)(apps\/mobile\/src|packages\/[a-z]+\/src)\//.test(rel(m.path));
const pkgOf = m => { const r = rel(m.path); const n = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(r); return n ? n[1] : isApp(m) ? (/(apps\/mobile|packages\/[a-z]+)/.exec(r)?.[1] ?? 'app') : '(other)'; };

const all = [...modules.values()];
const sum = xs => xs.reduce((n, m) => n + m.bytes, 0);
const kb = n => Math.round(n / 1024);
const byPkg = list => { const t = new Map(); for (const m of list) t.set(pkgOf(m), (t.get(pkgOf(m)) ?? 0) + m.bytes); return [...t.entries()].sort((a, b) => b[1] - a[1]); };
const hbc = (() => { const d = join(repo, 'apps/mobile/dist/check/_expo/static/js/android'); if (!existsSync(d)) return null; const f = readdirSync(d).find(x => x.endsWith('.hbc')); return f ? statSync(join(d, f)).size : null; })();

const report = {
  bundle: { minifiedKb: kb(code.length), hermesBytecodeKb: hbc == null ? null : kb(hbc), modules: all.length, appModules: all.filter(isApp).length },
  largestOverall: byPkg(all).slice(0, 12).map(([name, bytes]) => ({ name, kb: kb(bytes) })),
};

const out = join(repo, 'docs/perf');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'bundle-latest.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
