/** Which language talking is recognised in. The person picks it; nothing is detected from the audio. */

import type { VoiceLang } from '../../modules/parabolic-asr/src';

export type { VoiceLang };

export const VOICE_LANGUAGES: { value: VoiceLang; label: string }[] = [{ value: 'en', label: 'English' }, { value: 'ru', label: 'Русский' }];

export const isVoiceLang = (v: unknown): v is VoiceLang => v === 'en' || v === 'ru';

/** What the person chose, else Russian on a Russian phone and English anywhere else. */
export const voiceLangFor = (saved: VoiceLang | null, locale: string): VoiceLang => saved ?? (/^ru([-_]|$)/i.test(locale) ? 'ru' : 'en');

export function deviceLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return 'en';
  }
}
