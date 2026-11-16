/**
 * Reads an exported Android bundle (`expo export --no-bytecode --source-maps`) and reports its size, its module
 * count, and which modules run before the first screen can draw. Run with `npm run perf:bundle`.
 *
 * "Runs at start-up" is worked out from the code, not timed: starting from the bundle's entry points and from the
 * two routes every launch renders (`_layout` and `index`), it follows every `require` that sits at the top level of
 * a module. A `require` inside a function runs only when that function is called, so it is not followed. That makes
 * this a floor: a function called during start-up can pull in more.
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

const FN = new Set(['FunctionExpression', 'ArrowFunctionExpression', 'FunctionDeclaration']);

/** The dependency slots a module requires as soon as it is evaluated. */
function eagerSlots(factory) {
  const [, req, impDefault, impAll, , , depMap] = factory.params.map(p => p.name);
  const callers = new Set([req, impDefault, impAll].filter(Boolean));
  const slots = new Set();
  const visit = (node, lazy) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'CallExpression') {
      const c = node.callee, a = node.arguments[0];
      if (!lazy && c.type === 'Identifier' && callers.has(c.name) && a?.type === 'MemberExpression' && a.object.name === depMap && a.property.type === 'Literal') slots.add(a.property.value);
      // A function that is called where it is written runs now.
      if (FN.has(c.type)) { visit(c.body, lazy); for (const p of c.params) visit(p, lazy); for (const x of node.arguments) visit(x, lazy); return; }
    }
    if (FN.has(node.type)) { visit(node.body, true); for (const p of node.params) visit(p, true); return; }
    for (const k in node) {
      if (k === 'type' || k === 'start' || k === 'end') continue;
      const v = node[k];
      if (Array.isArray(v)) for (const x of v) visit(x, lazy);
      else if (v && typeof v.type === 'string') visit(v, lazy);
    }
  };
  visit(factory.body, false);
  return slots;
}

const modules = new Map();
const entries = [];
// One module per `__d(...)`. A module can span lines (a template string with line breaks), so lines are gathered
// until the next module starts.
const lines = code.split('\n');
const starts = lines.map((l, i) => (l.startsWith('__d(') || l.startsWith('__r(') || l.startsWith('//# ') ? i : -1)).filter(i => i >= 0);
starts.forEach((i, n) => {
  const first = lines[i];
  if (first.startsWith('__r(')) { entries.push(Number(/^__r\((\d+)\)/.exec(first)?.[1])); return; }
  if (!first.startsWith('__d(')) return;
  const text = lines.slice(i, starts[n + 1] ?? lines.length).join('\n');
  const call = acorn.parse(text, { ecmaVersion: 'latest' }).body[0].expression;
  const [factory, id, deps] = call.arguments;
  const depIds = deps.elements.map(e => e.value);
  // The source a little way into the module, past the wrapper Metro adds.
  let path = null;
  for (const column of [40, 80, 160, 400, 1200]) { const p = map.originalPositionFor({ line: i + 1, column: Math.min(column, first.length - 1) }); if (p.source) { path = p.source; break; } }
  modules.set(id.value, { id: id.value, bytes: text.length, deps: depIds, eager: [...eagerSlots(factory)].map(s => depIds[s]).filter(d => d != null), path: path ?? '(unknown)' });
});

const rel = p => p.replace(/^.*?\/parabolic\//, '').replace(/^\/+/, '');
const isApp = m => /(^|\/)(apps\/mobile\/src|packages\/[a-z]+\/src)\//.test(rel(m.path));
const pkgOf = m => { const r = rel(m.path); const n = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(r); return n ? n[1] : isApp(m) ? (/(apps\/mobile|packages\/[a-z]+)/.exec(r)?.[1] ?? 'app') : '(other)'; };

const roots = [...entries];
for (const m of modules.values()) if (/apps\/mobile\/src\/app\/(_layout|index)\.tsx$/.test(m.path)) roots.push(m.id);
const startup = new Set();
const queue = [...roots];
while (queue.length) {
  const id = queue.pop();
  if (startup.has(id) || !modules.has(id)) continue;
  startup.add(id);
  queue.push(...modules.get(id).eager);
}

const all = [...modules.values()];
const sum = xs => xs.reduce((n, m) => n + m.bytes, 0);
const kb = n => Math.round(n / 1024);
const started = all.filter(m => startup.has(m.id));
const byPkg = list => { const t = new Map(); for (const m of list) t.set(pkgOf(m), (t.get(pkgOf(m)) ?? 0) + m.bytes); return [...t.entries()].sort((a, b) => b[1] - a[1]); };
const hbc = (() => { const d = join(repo, 'apps/mobile/dist/check/_expo/static/js/android'); if (!existsSync(d)) return null; const f = readdirSync(d).find(x => x.endsWith('.hbc')); return f ? statSync(join(d, f)).size : null; })();

const report = {
  bundle: { minifiedKb: kb(code.length), hermesBytecodeKb: hbc == null ? null : kb(hbc), modules: all.length, appModules: all.filter(isApp).length },
  startup: {
    modules: started.length, kb: kb(sum(started)),
    appModules: started.filter(isApp).length, appKb: kb(sum(started.filter(isApp))),
    shareOfBundle: Math.round((sum(started) / sum(all)) * 100),
  },
  deferred: { modules: all.length - started.length, kb: kb(sum(all) - sum(started)), appModules: all.filter(m => isApp(m) && !startup.has(m.id)).length },
  largestAtStartup: byPkg(started).slice(0, 12).map(([name, bytes]) => ({ name, kb: kb(bytes) })),
  largestOverall: byPkg(all).slice(0, 12).map(([name, bytes]) => ({ name, kb: kb(bytes) })),
};

const out = join(repo, 'docs/perf');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'bundle-latest.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
