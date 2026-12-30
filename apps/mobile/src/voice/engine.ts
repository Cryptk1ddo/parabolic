/** Which recogniser talking uses. */

import type { PackState } from '../../modules/parabolic-asr/src';

/** The platform recogniser stays off until it is shown to work with no network (ADR 0012). */
export const PLATFORM_SPEECH_VERIFIED_OFFLINE: boolean = false;

export function chooseEngine(a: { supported: boolean; pack: PackState; platformReady: boolean; verified: boolean }): 'tinyasr' | 'platform' | 'none' {
  if (a.supported && a.pack === 'installed') return 'tinyasr';
  return a.verified && a.platformReady ? 'platform' : 'none';
}
