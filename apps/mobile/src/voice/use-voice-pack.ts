/** The voice pack as the screens see it: what is on the phone, and the one change being made to it. */

import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { asr, type AsrModule } from '../../modules/parabolic-asr/src';
import { VOICE_LANGUAGES, type VoiceLang } from './language';
import { PACK_FILES, installProblem, megabytes } from './pack';

export type PackView =
  | { kind: 'unsupported' } | { kind: 'absent' } | { kind: 'corrupt' } | { kind: 'installed'; bytes: number }
  | { kind: 'busy'; phase: 'download' | 'check'; fraction: number }
  | { kind: 'failed'; message: string; metered: boolean };

export interface PackStore {
  view: PackView;
  /** Reads the phone again. A change in progress is left alone. */
  refresh(): void;
  install(allowMetered: boolean): Promise<void>;
  cancel(): void;
  remove(): Promise<void>;
  importFiles(uris: string[]): Promise<void>;
}

const codeOf = (e: unknown): string => {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'E_ENGINE';
};

const failure = (code: string, message: string): PackView => ({ kind: 'failed', message, metered: code === 'E_METERED' });

export function createPackStore(module: AsrModule | null): UseBoundStore<StoreApi<PackStore>> {
  const supported = module?.isSupported() ? module : null;

  const read = (): PackView => {
    if (!supported) return { kind: 'unsupported' };
    try {
      const { state, bytes } = supported.packInfo();
      return state === 'installed' ? { kind: 'installed', bytes } : { kind: state };
    } catch (e) {
      const code = codeOf(e);
      return failure(code, installProblem(code) ?? '');
    }
  };

  return create<PackStore>()((set, get) => {
    let running = false;

    /** One change at a time: busy until it settles, then what is on the phone or why it failed. */
    const change = async (phase: 'download' | 'check', work: (m: AsrModule) => Promise<void>) => {
      if (!supported || running) return;
      running = true;
      set({ view: { kind: 'busy', phase, fraction: 0 } });
      let listening = true; // progress can still arrive after the promise has settled
      let sub: { remove(): void } | undefined;
      try {
        sub = supported.addListener('onInstall', e => {
          if (listening) set({ view: { kind: 'busy', phase: e.phase, fraction: e.total > 0 ? Math.min(1, e.received / e.total) : 0 } });
        });
        await work(supported);
        set({ view: read() });
      } catch (e) {
        const code = codeOf(e);
        const message = installProblem(code);
        set({ view: message == null ? read() : failure(code, message) });
      } finally {
        listening = false;
        running = false;
        sub?.remove();
      }
    };

    return {
      view: read(),
      refresh() {
        if (running) return;
        const next = read();
        // With nothing on the phone, why the last try failed is still the thing to say.
        if (next.kind === 'absent' && get().view.kind === 'failed') return;
        set({ view: next });
      },
      install: allowMetered => change('download', m => m.installPack(PACK_FILES, allowMetered)),
      cancel() {
        if (running) supported?.cancelInstall();
      },
      remove: () => change('check', m => m.deletePack()),
      importFiles: uris => change('check', m => m.importPack(PACK_FILES, uris)),
    };
  });
}

export const usePack = createPackStore(asr);

const packWords = (view: PackView): string => {
  switch (view.kind) {
    case 'unsupported': return 'Not available';
    case 'absent': return 'Not downloaded';
    case 'corrupt': return 'Download again';
    case 'installed': return megabytes(view.bytes);
    case 'busy': return 'Working';
    case 'failed': return 'Needs attention';
  }
};

/** The line under "Voice" in Settings. */
export const voiceStatus = (lang: VoiceLang, view: PackView): string =>
  `${VOICE_LANGUAGES.find(l => l.value === lang)?.label ?? lang} · ${packWords(view)}`;
