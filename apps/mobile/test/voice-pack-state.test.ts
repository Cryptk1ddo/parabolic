import { describe, expect, it } from 'vitest';
import type { AsrEvents, AsrModule, PackState } from '../modules/parabolic-asr/src';
import { installProblem, PACK_FILES } from '../src/voice/pack';
import { createPackStore, voiceStatus, type PackView } from '../src/voice/use-voice-pack';

const coded = (code: string) => Object.assign(new Error('native'), { code });

/** A module whose installs, imports and deletes stay open until the test settles them. */
function fake(state: PackState = 'absent') {
  const disk = { state, bytes: state === 'absent' ? 0 : 40_461_808 };
  const calls: { name: string; args: unknown[] }[] = [];
  const listeners = new Set<AsrEvents['onInstall']>();
  let pending: { resolve(): void; reject(e: unknown): void } | null = null;
  const open = (name: string, ...args: unknown[]) => new Promise<void>((resolve, reject) => {
    calls.push({ name, args });
    pending = { resolve, reject };
  });
  const module = {
    isSupported: () => true,
    packInfo: () => ({ ...disk }),
    network: () => 'unmetered' as const,
    installPack: (files: unknown, allowMetered: boolean) => open('install', files, allowMetered),
    importPack: (files: unknown, uris: string[]) => open('import', files, uris),
    deletePack: () => open('delete'),
    cancelInstall: () => { calls.push({ name: 'cancel', args: [] }); pending?.reject(coded('E_CANCELLED')); },
    addListener: (_name: string, fn: AsrEvents['onInstall']) => { listeners.add(fn); return { remove: () => { listeners.delete(fn); } }; },
  } as unknown as AsrModule;
  return {
    module, calls, listeners,
    progress: (received: number, total: number, phase: 'download' | 'check') => listeners.forEach(f => f({ received, total, phase })),
    succeed(next: PackState = 'installed') { Object.assign(disk, { state: next, bytes: next === 'absent' ? 0 : 40_461_808 }); pending?.resolve(); },
    fail(code: string) { pending?.reject(coded(code)); },
  };
}

const view = (s: { getState(): { view: PackView } }) => s.getState().view;

describe('voice pack state', () => {
  it('is unsupported without the module, and does nothing', async () => {
    const s = createPackStore(null);
    expect(view(s)).toEqual({ kind: 'unsupported' });
    await s.getState().install(false);
    await s.getState().remove();
    await s.getState().importFiles(['content://a']);
    s.getState().cancel();
    s.getState().refresh();
    expect(view(s)).toEqual({ kind: 'unsupported' });
  });

  it('is unsupported when the build has no speech library', () => {
    const f = fake();
    f.module.isSupported = () => false;
    expect(view(createPackStore(f.module))).toEqual({ kind: 'unsupported' });
  });

  it('goes from absent through busy to installed, downloading only when asked', async () => {
    const f = fake();
    const s = createPackStore(f.module);
    expect(view(s)).toEqual({ kind: 'absent' });
    expect(f.calls).toEqual([]);
    const done = s.getState().install(false);
    expect(view(s)).toEqual({ kind: 'busy', phase: 'download', fraction: 0 });
    expect(f.calls).toEqual([{ name: 'install', args: [PACK_FILES, false] }]);
    f.progress(25, 100, 'download');
    expect(view(s)).toEqual({ kind: 'busy', phase: 'download', fraction: 0.25 });
    f.progress(100, 100, 'check');
    expect(view(s)).toEqual({ kind: 'busy', phase: 'check', fraction: 1 });
    s.getState().refresh();
    expect(view(s).kind).toBe('busy');
    f.succeed();
    await done;
    expect(view(s)).toEqual({ kind: 'installed', bytes: 40_461_808 });
    expect(f.listeners.size).toBe(0);
  });

  it('ignores progress that arrives after the install has settled', async () => {
    const f = fake();
    let late: AsrEvents['onInstall'] = () => undefined;
    const add = f.module.addListener;
    f.module.addListener = ((name: 'onInstall', fn: AsrEvents['onInstall']) => { late = fn; return add(name, fn); }) as AsrModule['addListener'];
    const s = createPackStore(f.module);
    const done = s.getState().install(false);
    f.succeed();
    await done;
    late({ received: 1, total: 2, phase: 'download' });
    expect(view(s).kind).toBe('installed');
  });

  it('returns to absent with no message when cancelled', async () => {
    const f = fake();
    const s = createPackStore(f.module);
    const done = s.getState().install(false);
    s.getState().cancel();
    await done;
    expect(view(s)).toEqual({ kind: 'absent' });
    expect(f.listeners.size).toBe(0);
  });

  it('marks a metered refusal, and downloads when mobile data is allowed', async () => {
    const f = fake();
    const s = createPackStore(f.module);
    const first = s.getState().install(false);
    f.fail('E_METERED');
    await first;
    expect(view(s)).toEqual({ kind: 'failed', message: installProblem('E_METERED'), metered: true });
    const second = s.getState().install(true);
    expect(f.calls[1]).toEqual({ name: 'install', args: [PACK_FILES, true] });
    f.succeed();
    await second;
    expect(view(s).kind).toBe('installed');
  });

  it('can be tried again after files that did not match', async () => {
    const f = fake();
    const s = createPackStore(f.module);
    const first = s.getState().install(false);
    f.fail('E_CHECKSUM');
    await first;
    expect(view(s)).toEqual({ kind: 'failed', message: installProblem('E_CHECKSUM'), metered: false });
    s.getState().refresh(); // nothing on disk, so the reason stays
    expect(view(s).kind).toBe('failed');
    const second = s.getState().install(false);
    expect(view(s).kind).toBe('busy');
    f.succeed();
    await second;
    expect(view(s).kind).toBe('installed');
  });

  it('starts one download for two quick presses', async () => {
    const f = fake();
    const s = createPackStore(f.module);
    const a = s.getState().install(false);
    const b = s.getState().install(false);
    expect(f.calls).toHaveLength(1);
    f.succeed();
    await Promise.all([a, b]);
  });

  it('shows the pack that is still there after a failed change', async () => {
    const f = fake('installed');
    const s = createPackStore(f.module);
    const done = s.getState().importFiles(['content://a']);
    expect(view(s).kind).toBe('busy');
    f.fail('E_CHECKSUM');
    await done;
    expect(view(s).kind).toBe('failed');
    s.getState().refresh();
    expect(view(s)).toEqual({ kind: 'installed', bytes: 40_461_808 });
  });

  it('deletes and imports, busy while it works', async () => {
    const f = fake('installed');
    const s = createPackStore(f.module);
    const removing = s.getState().remove();
    expect(view(s).kind).toBe('busy');
    f.succeed('absent');
    await removing;
    expect(view(s)).toEqual({ kind: 'absent' });
    const importing = s.getState().importFiles(['content://a', 'content://b']);
    expect(f.calls[1]).toEqual({ name: 'import', args: [PACK_FILES, ['content://a', 'content://b']] });
    f.succeed();
    await importing;
    expect(view(s).kind).toBe('installed');
  });

  it('reports a damaged pack', () => {
    expect(view(createPackStore(fake('corrupt').module))).toEqual({ kind: 'corrupt' });
  });
});

describe('the status in Settings', () => {
  it('says the language and the pack in a few words', () => {
    expect(voiceStatus('en', { kind: 'installed', bytes: 40_461_808 })).toBe('English · 40 MB');
    expect(voiceStatus('ru', { kind: 'absent' })).toBe('Русский · Not downloaded');
    expect(voiceStatus('en', { kind: 'unsupported' })).toBe('English · Not available');
  });
});
