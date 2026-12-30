/** On-device speech recognition (ADR 0012). Android builds only; `asr` is null everywhere else. */

export type VoiceLang = 'en' | 'ru';
export type PackState = 'absent' | 'installed' | 'corrupt';
export type StopReason = 'cap' | 'interrupted' | 'background' | 'engine';
export type AsrErrorCode = 'E_NO_PACK' | 'E_MIC_BUSY' | 'E_MIC_DENIED' | 'E_ENGINE' | 'E_LANG'
  | 'E_NETWORK' | 'E_METERED' | 'E_CHECKSUM' | 'E_SPACE' | 'E_CANCELLED';

export interface PackFile { name: string; url: string; gzBytes: number; gzSha256: string; bytes: number; sha256: string }

export interface AsrEvents {
  onSpeech(e: { id: number; json: string }): void;
  onLevel(e: { id: number; level: number }): void; // 0 to 1, every 100 ms
  onStopped(e: { id: number; reason: StopReason }): void;
  onInstall(e: { received: number; total: number; phase: 'download' | 'check' }): void;
}

export interface AsrModule {
  isSupported(): boolean;
  packInfo(): { state: PackState; bytes: number };
  network(): 'unmetered' | 'metered' | 'offline';
  installPack(files: PackFile[], allowMetered: boolean): Promise<void>;
  cancelInstall(): void;
  importPack(files: PackFile[], uris: string[]): Promise<void>;
  deletePack(): Promise<void>;
  prepare(): void;
  start(id: number, lang: VoiceLang): Promise<void>; // resolves when the microphone is open
  finish(id: number): Promise<string>; // the last events as JSON
  cancel(id: number): void;
  lastError?(): string | null;
  addListener<K extends keyof AsrEvents>(name: K, fn: AsrEvents[K]): { remove(): void };
}

// Loaded with `require` inside `try`: `expo` cannot load outside an app (under vitest it throws), and a
// top-level import would take every file that imports this one down with it.
function load(): AsrModule | null {
  try {
    const expo = require('expo') as typeof import('expo'); // eslint-disable-line @typescript-eslint/no-require-imports
    return expo.requireOptionalNativeModule<AsrModule>('ParabolicAsr');
  } catch {
    return null;
  }
}

/** null on iOS, web, Expo Go, tests and older builds. */
export const asr: AsrModule | null = load();
