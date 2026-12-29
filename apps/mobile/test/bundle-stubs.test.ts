/**
 * `metro.config.js` leaves some modules out of the bundle by resolving them to nothing. That is only safe while no
 * code that ships uses them, and these tests read the sources to hold it to that.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface LeftOut { packages: string[]; kept: string[]; presets: string[] }
interface MetroConfig {
  leftOut: LeftOut;
  resolver: { resolveRequest: (context: unknown, name: string, platform: string) => { type: string } };
  transformer: { getTransformOptions: () => Promise<{ transform: Record<string, boolean> }> };
}

const require = createRequire(import.meta.url);
const config = require('../metro.config.js') as MetroConfig;
const { leftOut } = config;

const packageDir = (name: string) => dirname(require.resolve(`${name}/package.json`));
const appSrc = join(__dirname, '../src');
const reanimatedAnimations = join(packageDir('react-native-reanimated'), 'src/layoutReanimation/defaultAnimations');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /(?<!\.d)\.(tsx?|jsx?)$/.test(entry.name) ? [path] : [];
  });
}
const naming = (files: string[], pattern: RegExp) => files.filter(f => pattern.test(readFileSync(f, 'utf8')));

const passedOn = { type: 'sourceFile' };
const resolve = (name: string, from: string) =>
  config.resolver.resolveRequest({ originModulePath: from, resolveRequest: () => passedOn }, name, 'android');

describe('modules left out of the bundle', () => {
  it('leaves out only Reanimated presets that nothing shipped names', () => {
    const names = leftOut.presets.flatMap(preset => {
      const classes = [...readFileSync(join(reanimatedAnimations, `${preset}.ts`), 'utf8').matchAll(/^export class (\w+)/gm)];
      expect(classes.length, preset).toBeGreaterThan(0);
      return classes.map(c => c[1]);
    });
    const files = [
      appSrc,
      join(packageDir('number-flow-react-native'), 'src'),
      join(packageDir('@swmansion/react-native-bottom-sheet'), 'src'),
      join(packageDir('expo-router'), 'build'),
    ].flatMap(sources);

    expect(naming(files, new RegExp(`\\b(${names.join('|')})\\b`))).toEqual([]);
  });

  it('leaves out only packages the app does not import', () => {
    expect(naming(sources(appSrc), new RegExp(`['"](${leftOut.packages.join('|')})[/'"]`))).toEqual([]);
  });

  it('resolves the unused packages and their subpaths to nothing', () => {
    const from = join(packageDir('expo-router'), 'build/optional-libraries/expo-ui.js');
    for (const name of ['expo-symbols', '@expo/ui', '@expo/ui/jetpack-compose', '@expo/ui/jetpack-compose/modifiers'])
      expect(resolve(name, from), name).toEqual({ type: 'empty' });
    expect(resolve('expo-font', from)).toBe(passedOn);
  });

  it('keeps the masked view the animated numbers fade their edges with', () => {
    const numberFlow = join(packageDir('number-flow-react-native'), 'src/native/MaskedView.tsx');
    for (const name of leftOut.kept) {
      expect(readFileSync(numberFlow, 'utf8')).toContain(name);
      expect(resolve(name, numberFlow), name).toBe(passedOn);
    }
    expect(leftOut.kept).not.toEqual([]);
  });

  it('resolves the unused presets to nothing only for Reanimated’s own list of them', () => {
    const list = join(reanimatedAnimations, 'index.ts');
    for (const preset of leftOut.presets) expect(resolve(`./${preset}`, list), preset).toEqual({ type: 'empty' });
    expect(resolve('./Fade', list)).toBe(passedOn);
    expect(resolve('./Slide', join(appSrc, 'design/motion.ts'))).toBe(passedOn);
  });

  it('runs a module only when something first asks for it', async () => {
    const { transform } = await config.transformer.getTransformOptions();
    expect(transform).toEqual({ experimentalImportSupport: true, inlineRequires: true });
  });
});
