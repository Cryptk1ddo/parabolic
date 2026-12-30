/** Pure helpers for dictation: piecing results together and deciding which recogniser errors matter. */

export type DictationProblem =
  | 'unsupported' // no on-device recogniser
  | 'asked' // the permission dialog just took the touch; hold again
  | 'denied'
  | 'language' // the language pack for on-device speech is missing
  | 'no_pack' // nothing on this phone can recognise speech yet
  | 'busy' // a call or another recording has the microphone
  | 'interrupted' // something took the microphone while listening
  | 'failed';

/** Words already settled, and the phrase still being spoken. */
export interface Heard { done: string; live: string }

export const NOTHING_HEARD: Heard = { done: '', live: '' };

/** Adds one recogniser result. A final result settles its phrase; an interim one replaces the phrase in progress. */
export function addResult(h: Heard, text: string, isFinal: boolean): Heard {
  return isFinal ? { done: `${h.done} ${text}`.trim(), live: '' } : { done: h.done, live: text };
}

export function heardText(h: Heard): string {
  return `${h.done} ${h.live}`.trim();
}

/**
 * What a recogniser error means for the person. Silence, a timeout or our own abort are not problems: the
 * session simply ends, and keeps going if the finger is still down. Everything else stops talking with a reason.
 */
export function problemFor(code: string): DictationProblem | null {
  switch (code) {
    case 'no-speech':
    case 'speech-timeout':
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return 'denied';
    case 'language-not-supported':
      return 'language';
    default:
      return 'failed';
  }
}
