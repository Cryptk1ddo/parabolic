/** The speech module cannot be built here, so these tests read its files and hold the promises made about them. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = join(__dirname, '..');
const root = join(app, '../..');
const moduleDir = join(app, 'modules/parabolic-asr');
const read = (path: string) => readFileSync(path, 'utf8');

function files(dir: string, ending: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path, ending);
    return ending.test(entry.name) ? [path] : [];
  });
}

describe('speech module', () => {
  it('is Android only', () => {
    const config = JSON.parse(read(join(moduleDir, 'expo-module.config.json'))) as { platforms: string[]; android: { modules: string[] } };
    expect(config.platforms).toEqual(['android']);
    expect(config.android.modules).toContain('studio.dfrnt.parabolic.asr.ParabolicAsrModule');
  });

  it('is pinned', () => {
    const script = read(join(moduleDir, 'scripts/build-tinyasr-android.sh'));
    expect(script).toContain('c2e03f26442ab2e4b9e14c3919a85eede2f86d84');
    expect(script).toContain('27.1.12297006');
    const vendored = readFileSync(join(moduleDir, 'android/src/main/cpp/tinyasr.h'));
    expect(vendored.equals(readFileSync(join(root, 'docs/asr/tinyasr.h')))).toBe(true);
  });

  it('never commits the library', () => {
    expect(read(join(moduleDir, '.gitignore')).split('\n')).toContain('android/src/main/jniLibs/');
  });

  it('cannot log speech', () => {
    const native = files(join(moduleDir, 'android/src'), /\.(kt|c)$/);
    const js = [...files(join(app, 'src/voice'), /\.tsx?$/), ...files(join(moduleDir, 'src'), /\.tsx?$/)];
    expect(native.length).toBeGreaterThan(0);
    expect(js.length).toBeGreaterThan(0);
    // snprintf writes to a buffer, not to a log.
    expect(native.filter(f => /\bLog\.|println|printStackTrace|__android_log|(?<!sn)printf\(/.test(read(f)))).toEqual([]);
    expect(js.filter(f => /console\./.test(read(f)))).toEqual([]);
  });

  it('keeps words out of crash reports', () => {
    // Rust hands a panic's message to android_set_abort_message, which it finds with dlsym; some messages quote text.
    const cmake = read(join(moduleDir, 'android/CMakeLists.txt'));
    const bridge = read(join(moduleDir, 'android/src/main/cpp/parabolic_asr.c'));
    expect(cmake).toContain('-Wl,--wrap=dlsym');
    expect(bridge).toMatch(/__wrap_dlsym\([^)]*\) \{\s+if \([^\n]*"android_set_abort_message"\) == 0\) return NULL;/);
  });

  it('links for 16 KB pages', () => {
    expect(read(join(moduleDir, 'android/CMakeLists.txt'))).toContain('-Wl,-z,max-page-size=16384');
  });

  it('never records to a file', () => {
    // The pack installer writes the downloaded model; nothing else may open a file for writing or record into one.
    const sources = files(moduleDir, /\.(kt|java|c|ts)$/).filter(f => !f.endsWith('/PackInstaller.kt'));
    expect(sources.some(f => f.endsWith('/MicCapture.kt'))).toBe(true);
    expect(sources.filter(f => /FileOutputStream|MediaRecorder|setOutputFile/.test(read(f)))).toEqual([]);
  });

  it('imports as absent where there is no native module', async () => {
    const { asr } = await import('../modules/parabolic-asr/src');
    expect(asr).toBeNull();
  });
});
