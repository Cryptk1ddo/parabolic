import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../../scheduler/test/research/register';

const DIR = `${REPO_ROOT}packages/agent/src`;
const files = readdirSync(DIR).filter(f => f.endsWith('.ts'));
const read = (f: string) => readFileSync(`${DIR}/${f}`, 'utf8');
const importsOf = (src: string) => [...src.matchAll(/(?:from|import)\s+'([^']+)'/g)].map(m => m[1]!);

describe('agent package boundary', () => {
  it('has the files this test expects', () => {
    for (const f of ['draft', 'edit', 'outbound', 'prompt', 'plan', 'preview', 'ports', 'scripted', 'router', 'spend', 'policy', 'events', 'run', 'eval-cases', 'eval', 'index']) expect(files).toContain(`${f}.ts`);
  });

  it('imports only shared or relative modules, except preview and plan which may also import the scheduler', () => {
    for (const f of files) {
      for (const spec of importsOf(read(f))) {
        const allowed = spec === '@parabolic/shared' || spec.startsWith('./') || (spec === '@parabolic/scheduler' && (f === 'preview.ts' || f === 'plan.ts'));
        expect(allowed, `${f} imports ${spec}`).toBe(true);
      }
    }
  });

  it('keeps the evaluation suite out of the package entry point', () => {
    for (const f of files) {
      for (const spec of importsOf(read(f))) {
        if (spec !== './eval' && spec !== './eval-cases') continue;
        expect(f === 'eval.ts' && spec === './eval-cases', `${f} imports ${spec}`).toBe(true);
      }
    }
  });

  it('does no I/O, reads no clock and uses no randomness', () => {
    for (const f of files) {
      const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/fetch\(|Date\.now|new Date\(|Math\.random|require\(|import\(|localStorage|AsyncStorage|process\.env/);
      expect(code, f).not.toMatch(/Intl\.DateTimeFormat\(\)\.resolvedOptions|getTimezoneOffset|from '(react|react-native|expo)/);
    }
  });

  it('is compiled without DOM types, so fetch and friends do not type-check here', () => {
    expect(readFileSync(`${REPO_ROOT}packages/agent/tsconfig.json`, 'utf8')).not.toMatch(/DOM/);
  });

  it('keeps health, check-in, capacity, calendar and engine types out of the outbound path', () => {
    for (const f of ['outbound.ts', 'prompt.ts', 'run.ts', 'ports.ts']) {
      expect(read(f), f).not.toMatch(/HealthSample|SubjectiveReport|CapacityEstimate|EstimateDay|FixedEvent|EngineInput/);
    }
  });
});
