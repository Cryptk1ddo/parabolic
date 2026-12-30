import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AsrModule } from '../modules/parabolic-asr/src';
import { modulePresence, readLastEngineError, recordVoiceError, useVoiceDiagnostics } from '../src/voice/diagnostics';
import { createTinySession } from '../src/voice/tinyasr-session';

function fakeModule(overrides: Partial<AsrModule> = {}): AsrModule {
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  return {
    isSupported: () => true,
    packInfo: () => ({ state: 'installed', bytes: 40_000_000 }),
    network: () => 'unmetered',
    installPack: async () => undefined,
    cancelInstall: () => undefined,
    importPack: async () => undefined,
    deletePack: async () => undefined,
    prepare: () => undefined,
    start: async () => undefined,
    finish: async () => '[]',
    cancel: () => undefined,
    lastError: () => null,
    addListener(name, fn) {
      let set = listeners.get(name);
      if (!set) { set = new Set(); listeners.set(name, set); }
      set.add(fn as (e: unknown) => void);
      return { remove: () => { set?.delete(fn as (e: unknown) => void); } };
    },
    ...overrides,
  };
}

describe('voice diagnostics', () => {
  beforeEach(() => {
    recordVoiceError(null);
  });

  it('reports module presence for missing, unsupported and supported modules', () => {
    expect(modulePresence(null)).toBe('missing');
    expect(modulePresence(fakeModule({ isSupported: () => false }))).toBe('unsupported');
    expect(modulePresence(fakeModule({ isSupported: () => { throw new Error('boom'); } }))).toBe('unsupported');
    expect(modulePresence(fakeModule({ isSupported: () => true }))).toBe('supported');
  });

  it('prefers native lastError over js error, and falls back cleanly when lastError is absent', () => {
    expect(readLastEngineError(null, null)).toBeNull();
    expect(readLastEngineError(null, 'no_pack')).toBe('js: no_pack');
    expect(readLastEngineError(fakeModule({ lastError: () => 'mic_open_failed' }), 'failed')).toBe('native: mic_open_failed');
    expect(readLastEngineError(fakeModule({ lastError: undefined }), 'denied')).toBe('js: denied');
  });

  it('records start failure codes in tinyasr-session without logging speech', async () => {
    const mod = fakeModule({
      start: async () => { throw Object.assign(new Error('nope'), { code: 'E_MIC_BUSY' }); },
    });
    const session = createTinySession(mod, {
      heard: () => undefined,
      level: () => undefined,
      problem: () => undefined,
      cap: () => undefined,
    });
    const problem = await session.start('en');
    expect(problem).toBe('busy');
    expect(useVoiceDiagnostics.getState().lastError).toBe('start:E_MIC_BUSY');
  });

  it('filters Android recording silence callbacks to this AudioRecord session id', () => {
    const mic = readFileSync(
      join(__dirname, '../modules/parabolic-asr/android/src/main/java/studio/dfrnt/parabolic/asr/MicCapture.kt'),
      'utf8',
    );
    expect(mic).toContain('it.clientAudioSessionId == sessionId && it.isClientSilenced');
  });
});
