import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AsrEvents, AsrModule } from '../modules/parabolic-asr/src';
import { PLATFORM_SPEECH_VERIFIED_OFFLINE, chooseEngine } from '../src/voice/engine';
import { createRecordingIds, createTinySession } from '../src/voice/tinyasr-session';

const word = (text: string) => ({ text, start: 0, end: 1 });
const commit = (...t: string[]) => JSON.stringify([{ type: 'commit', words: t.map(word) }]);
const partial = (...t: string[]) => JSON.stringify([{ type: 'partial', open: t.map(word), tail: [] }]);
const coded = (code: string) => Object.assign(new Error(code), { code });

interface Deferred<T> { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void; // assigned by the executor, which runs at once
  let reject!: (e: unknown) => void; // as above
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

function fake() {
  const listeners: { [K in keyof AsrEvents]: Set<AsrEvents[K]> } = { onSpeech: new Set(), onLevel: new Set(), onStopped: new Set(), onInstall: new Set() };
  const starts: ({ id: number; lang: string } & Deferred<void>)[] = [];
  const finishes = new Map<number, Deferred<string>>();
  const cancel = vi.fn<(id: number) => void>();
  const module = {
    start: (id: number, lang: string) => { const d = deferred<void>(); starts.push({ id, lang, ...d }); return d.promise; },
    finish: (id: number) => { const d = deferred<string>(); finishes.set(id, d); return d.promise; },
    cancel,
    addListener: <K extends keyof AsrEvents>(name: K, fn: AsrEvents[K]) => {
      listeners[name].add(fn);
      return { remove: () => { listeners[name].delete(fn); } };
    },
  } as unknown as AsrModule; // the session uses only these four
  return {
    module, starts, finishes, cancel,
    speech: (id: number, json: string) => listeners.onSpeech.forEach(f => f({ id, json })),
    levelOf: (id: number, level: number) => listeners.onLevel.forEach(f => f({ id, level })),
    stop: (id: number, reason: 'cap' | 'interrupted' | 'background' | 'engine') => listeners.onStopped.forEach(f => f({ id, reason })),
    listening: () => listeners.onSpeech.size + listeners.onLevel.size + listeners.onStopped.size,
  };
}

const spies = () => ({ heard: vi.fn(), level: vi.fn(), problem: vi.fn(), cap: vi.fn() });

async function open() {
  const f = fake();
  const on = spies();
  const session = createTinySession(f.module, on);
  const started = session.start('en');
  const id = f.starts[0]?.id ?? 0;
  f.starts[0]?.resolve();
  expect(await started).toBeNull();
  return { f, on, session, id };
}
const flush = () => new Promise<void>(r => { setTimeout(r, 0); });

afterEach(() => { vi.useRealTimers(); });

describe('chooseEngine', () => {
  const base = { supported: true, pack: 'installed', platformReady: true, verified: false } as const;

  it('uses TinyASR when it is supported and the pack is installed', () => {
    expect(chooseEngine(base)).toBe('tinyasr');
    expect(chooseEngine({ ...base, verified: true })).toBe('tinyasr');
  });

  it('offers nothing without a usable pack while the platform recogniser is unverified', () => {
    expect(chooseEngine({ ...base, pack: 'absent' })).toBe('none');
    expect(chooseEngine({ ...base, pack: 'corrupt' })).toBe('none');
    expect(chooseEngine({ ...base, supported: false })).toBe('none');
  });

  it('falls back to the platform only when it is both ready and verified', () => {
    expect(chooseEngine({ ...base, pack: 'absent', verified: true })).toBe('platform');
    expect(chooseEngine({ ...base, supported: false, verified: true, platformReady: false })).toBe('none');
  });

  it('keeps the platform recogniser off', () => {
    expect(PLATFORM_SPEECH_VERIFIED_OFFLINE).toBe(false);
  });
});

describe('recording ids', () => {
  it('counts up from the clock and stays a signed 32-bit integer', () => {
    const next = createRecordingIds(() => Date.UTC(2026, 11, 30));
    const a = next();
    expect(next()).toBe(a + 1);
    for (const at of [0, Date.UTC(2026, 11, 30), 199_999_999, 8.64e15]) {
      const id = createRecordingIds(() => at)();
      expect(Number.isInteger(id) && id > 0 && id <= 2_147_483_647).toBe(true);
    }
  });

  it('does not repeat after a reload a moment later', () => {
    const before = createRecordingIds(() => 5_000_000);
    const used = [before(), before(), before()];
    expect(used).not.toContain(createRecordingIds(() => 5_000_100)());
  });
});

describe('TinyASR session', () => {
  it('shows the words and level of its own recording and ignores other ids', async () => {
    const { f, on, id } = await open();
    f.speech(id + 1, commit('other'));
    f.levelOf(id + 1, 0.9);
    f.speech(id, partial('call'));
    f.levelOf(id, 0.5);
    expect(on.heard.mock.calls).toEqual([['call']]);
    expect(on.level.mock.calls).toEqual([[0.5]]);
  });

  it('applies the last events on top, including ones that arrive while finishing', async () => {
    const { f, session, id } = await open();
    f.speech(id, commit('call'));
    const said = session.finish();
    await flush();
    f.speech(id, commit('the'));
    f.finishes.get(id)?.resolve(commit('dentist'));
    expect(await said).toEqual({ text: 'call the dentist', sure: true });
    expect(f.listening()).toBe(0);
  });

  it('keeps the texts of two overlapping recordings apart', async () => {
    const { f, on, session, id } = await open();
    f.speech(id, partial('first'));
    const one = session.finish();
    const started = session.start('ru');
    const second = f.starts[1]?.id ?? 0;
    expect(second).not.toBe(id);
    f.starts[1]?.resolve();
    await started;
    on.heard.mockClear();
    f.speech(id, commit('first words'));
    f.speech(second, commit('second'));
    expect(on.heard.mock.calls).toEqual([['second']]);
    f.finishes.get(id)?.resolve('[]');
    expect(await one).toEqual({ text: 'first words first', sure: true });
    const two = session.finish();
    await flush();
    f.finishes.get(second)?.resolve('[]');
    expect(await two).toEqual({ text: 'second', sure: true });
    expect(f.cancel).not.toHaveBeenCalled();
  });

  it('waits for the microphone when finish comes first', async () => {
    const f = fake();
    const session = createTinySession(f.module, spies());
    const started = session.start('en');
    const said = session.finish();
    await flush();
    expect(f.finishes.size).toBe(0);
    f.starts[0]?.resolve();
    await started;
    await flush();
    f.finishes.get(f.starts[0]?.id ?? 0)?.resolve(commit('milk'));
    expect(await said).toEqual({ text: 'milk', sure: true });
  });

  it('gives the partial, unsure, when the final pass takes over five seconds', async () => {
    const { f, session, id } = await open();
    f.speech(id, partial('buy', 'milk'));
    vi.useFakeTimers();
    const said = session.finish();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await said).toEqual({ text: 'buy milk', sure: false });
    expect(f.cancel).toHaveBeenCalledWith(id);
    expect(f.listening()).toBe(0);
  });

  it('gives the partial, unsure, when the final pass fails', async () => {
    const { f, session, id } = await open();
    f.speech(id, partial('buy milk'));
    const said = session.finish();
    await flush();
    f.finishes.get(id)?.reject(coded('E_ENGINE'));
    expect(await said).toEqual({ text: 'buy milk', sure: false });
  });

  it('drops the words and calls the module once on cancel', async () => {
    const { f, on, session, id } = await open();
    f.speech(id, commit('secret'));
    session.cancel();
    session.cancel();
    f.speech(id, commit('late'));
    expect(f.cancel.mock.calls).toEqual([[id]]);
    expect(on.heard).toHaveBeenCalledTimes(1);
    expect(f.listening()).toBe(0);
    expect((await session.finish()).text).toBe('');
  });

  it('stays quiet when its own cancel refuses a pending start', async () => {
    const f = fake();
    const on = spies();
    const session = createTinySession(f.module, on);
    const started = session.start('en');
    session.cancel();
    f.starts[0]?.reject(coded('E_CANCELLED'));
    expect(await started).toBeNull();
    expect(on.problem).not.toHaveBeenCalled();
    expect(f.listening()).toBe(0);
  });

  it('cancels a recording nobody finished when a new one starts', async () => {
    const { f, on, session, id } = await open();
    void session.start('en');
    expect(f.cancel.mock.calls).toEqual([[id]]);
    on.heard.mockClear();
    f.speech(id, commit('late'));
    expect(on.heard).not.toHaveBeenCalled();
  });

  it.each([
    ['E_NO_PACK', 'no_pack'], ['E_MIC_BUSY', 'busy'], ['E_MIC_DENIED', 'denied'],
    ['E_LANG', 'language'], ['E_ENGINE', 'failed'], ['E_CANCELLED', 'failed'],
  ])('reports %s from start as %s', async (code, problem) => {
    const f = fake();
    const session = createTinySession(f.module, spies());
    const started = session.start('en');
    f.starts[0]?.reject(coded(code));
    expect(await started).toBe(problem);
    expect(f.listening()).toBe(0);
  });

  it.each([['interrupted', 'interrupted'], ['background', 'interrupted'], ['engine', 'failed']] as const)(
    'drops the words when recording stops with %s', async (reason, problem) => {
      const { f, on, session, id } = await open();
      f.speech(id, commit('half'));
      f.stop(id, reason);
      expect(on.problem).toHaveBeenCalledWith(problem);
      expect((await session.finish()).text).toBe('');
      expect(f.finishes.size).toBe(0);
    });

  it('keeps the words at the 30 second cap', async () => {
    const { f, on, session, id } = await open();
    f.speech(id, commit('long story'));
    f.stop(id, 'cap');
    expect(on.cap).toHaveBeenCalledTimes(1);
    expect(on.problem).not.toHaveBeenCalled();
    const said = session.finish();
    await flush();
    f.finishes.get(id)?.resolve('[]');
    expect(await said).toEqual({ text: 'long story', sure: true });
  });
});
