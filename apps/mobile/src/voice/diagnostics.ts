/** Privacy-safe voice diagnostics: fixed status and error codes only, never speech or paths. */

import { create } from 'zustand';
import type { AsrModule } from '../../modules/parabolic-asr/src';

export type ModulePresence = 'supported' | 'unsupported' | 'missing';

export const useVoiceDiagnostics = create<{ lastError: string | null }>(() => ({ lastError: null }));

export function recordVoiceError(code: string | null): void {
  useVoiceDiagnostics.setState({ lastError: code });
}

export function modulePresence(mod: AsrModule | null): ModulePresence {
  if (!mod) return 'missing';
  try {
    return mod.isSupported() ? 'supported' : 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export function readNativeError(mod: AsrModule | null): string | null {
  try {
    return mod?.lastError?.() ?? null;
  } catch {
    return null;
  }
}

/** Native stage error when available, otherwise the last JS-side code, or null. */
export function readLastEngineError(mod: AsrModule | null, jsError: string | null): string | null {
  const native = readNativeError(mod);
  if (native) return `native: ${native}`;
  if (jsError) return `js: ${jsError}`;
  return null;
}
