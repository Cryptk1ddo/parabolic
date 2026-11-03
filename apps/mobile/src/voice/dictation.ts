import { useRef, useState } from 'react';
import { Platform } from 'react-native';
import { withTiming, type SharedValue } from 'react-native-reanimated';
import { requireOptionalNativeModule } from 'expo';
import type * as Speech from 'expo-speech-recognition';
import { NOTHING_HEARD, addResult, heardText, problemFor, type DictationProblem, type Heard } from './transcript';

export type { DictationProblem } from './transcript';

// The native module ships only in development builds made after it was added. Without it, talking is unavailable
// instead of the whole app failing to start, which is what a top-level import does.
const speech: typeof Speech | null = requireOptionalNativeModule('ExpoSpeechRecognition')
  ? require('expo-speech-recognition') as typeof Speech // eslint-disable-line @typescript-eslint/no-require-imports
  : null;
const useSpeechRecognitionEvent: typeof Speech.useSpeechRecognitionEvent = speech ? speech.useSpeechRecognitionEvent : () => undefined;

/** Android may end a session after a pause; while the finger is still down it is restarted, at most this often. */
const MAX_RESTARTS = 4;

const OPTIONS = {
  requiresOnDeviceRecognition: true,
  interimResults: true,
  continuous: true,
  addsPunctuation: true,
  volumeChangeEventOptions: { enabled: true, intervalMillis: 90 },
} as const;

export const DICTATION_PROBLEM: Record<DictationProblem, string> = {
  unsupported: 'Talking needs on-device speech recognition, which this phone doesn’t offer.',
  asked: 'Microphone allowed. Hold the plus again to talk.',
  denied: 'Allow the microphone in Settings to add tasks by voice.',
  language: 'Install your language for on-device speech recognition, then try again.',
  failed: 'Couldn’t keep listening. Try again.',
};

/**
 * Hold-to-talk dictation for a task title. Recognition runs on the device only: if the phone cannot recognise
 * speech offline, talking is unavailable rather than falling back to a server, because people say health
 * details out loud (AGENTS.md rules 7 and 8). Audio is never saved and transcripts are never logged.
 *
 * `problem` reports errors that arrive after listening started (a missing language pack, the microphone taken by
 * a call), so the caller can stop showing "Listening…". Each one is a new object, so an effect sees repeats.
 */
export function useDictation(level: SharedValue<number>) {
  const [heard, setHeard] = useState('');
  const [problem, setProblem] = useState<{ kind: DictationProblem; seq: number } | null>(null);
  const seq = useRef(0);
  const words = useRef<Heard>(NOTHING_HEARD);
  const active = useRef(false); // a session is running or being restarted
  const stopping = useRef(false); // finish() or cancel() asked it to end
  const failed = useRef(false);
  const restarts = useRef(0);
  const waiting = useRef<((said: string) => void) | null>(null);

  const settle = () => {
    active.current = false;
    level.set(withTiming(0, { duration: 120 }));
    const w = waiting.current;
    waiting.current = null;
    w?.(heardText(words.current));
  };

  useSpeechRecognitionEvent('result', e => {
    words.current = addResult(words.current, e.results[0]?.transcript ?? '', e.isFinal);
    setHeard(heardText(words.current));
  });
  useSpeechRecognitionEvent('volumechange', e => {
    level.set(withTiming(Math.min(1, Math.max(0, e.value / 10)), { duration: 90 }));
  });
  useSpeechRecognitionEvent('error', e => {
    const p = problemFor(e.error);
    if (!p || stopping.current) return; // the 'end' that follows decides what happens next
    failed.current = true;
    seq.current += 1;
    setProblem({ kind: p, seq: seq.current });
  });
  useSpeechRecognitionEvent('end', () => {
    if (active.current && !stopping.current && !failed.current && restarts.current < MAX_RESTARTS && speech) {
      restarts.current += 1;
      try { speech.ExpoSpeechRecognitionModule.start(OPTIONS); return; } catch { /* fall through and settle */ }
    }
    settle();
  });

  /** Starts listening. Returns why it could not, or null once the microphone is open. */
  const start = async (): Promise<DictationProblem | null> => {
    if (Platform.OS === 'web' || !speech) return 'unsupported';
    // Android 12 only *prefers* offline recognition and may use a server; from 13 the recogniser is on-device by construction.
    if (Platform.OS === 'android' && Number(Platform.Version) < 33) return 'unsupported';
    const mod = speech.ExpoSpeechRecognitionModule;
    try {
      if (!mod.isRecognitionAvailable() || !mod.supportsOnDeviceRecognition()) return 'unsupported';
      const perm = await mod.getPermissionsAsync();
      if (!perm.granted) {
        if (!perm.canAskAgain) return 'denied';
        const asked = await mod.requestPermissionsAsync();
        return asked.granted ? 'asked' : 'denied';
      }
      words.current = NOTHING_HEARD;
      setHeard('');
      stopping.current = false;
      failed.current = false;
      restarts.current = 0;
      active.current = true;
      mod.start(OPTIONS);
      return null;
    } catch {
      active.current = false;
      return 'failed';
    }
  };

  /** Stops listening and resolves with everything heard, waiting briefly for the last words. */
  const finish = () => new Promise<string>(resolve => {
    stopping.current = true;
    if (!active.current) { resolve(heardText(words.current)); return; }
    waiting.current = resolve;
    speech?.ExpoSpeechRecognitionModule.stop();
    setTimeout(() => { if (waiting.current === resolve) settle(); }, 1500);
  });

  /** Stops listening and drops what was heard. */
  const cancel = () => {
    stopping.current = true;
    waiting.current = null;
    words.current = NOTHING_HEARD;
    setHeard('');
    if (active.current) speech?.ExpoSpeechRecognitionModule.abort();
    active.current = false;
    level.set(withTiming(0, { duration: 120 }));
  };

  return { heard, problem, start, finish, cancel };
}
