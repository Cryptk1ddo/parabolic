import { useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { withTiming, type SharedValue } from 'react-native-reanimated';
import { requireOptionalNativeModule } from 'expo';
import type * as Speech from 'expo-speech-recognition';
import { useStore } from '@/state/store';
import { asr, type PackState } from '../../modules/parabolic-asr/src';
import { recordVoiceError } from './diagnostics';
import { PLATFORM_SPEECH_VERIFIED_OFFLINE, chooseEngine } from './engine';
import { deviceLocale, voiceLangFor, type VoiceLang } from './language';
import { createTinySession, type Said } from './tinyasr-session';
import { NOTHING_HEARD, addResult, heardText, problemFor, type DictationProblem, type Heard } from './transcript';

export type { DictationProblem } from './transcript';
export type { Said } from './tinyasr-session';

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
  no_pack: 'Download the voice pack to talk.',
  busy: 'The microphone is in use. Try again after the call or recording.',
  interrupted: 'Stopped listening. Nothing was added.',
};

/** Whether TinyASR can run here and what it has downloaded. Read when talking is about to happen, never at start-up. */
function tinyState(): { supported: boolean; pack: PackState } {
  try {
    const supported = asr?.isSupported() ?? false;
    return { supported, pack: supported && asr ? asr.packInfo().state : 'absent' };
  } catch {
    return { supported: false, pack: 'absent' };
  }
}

function platformReady(): boolean {
  // Android 12 only *prefers* offline recognition and may use a server; from 13 the recogniser is on-device by construction.
  if (!speech || (Platform.OS === 'android' && Number(Platform.Version) < 33)) return false;
  try {
    const mod = speech.ExpoSpeechRecognitionModule;
    return mod.isRecognitionAvailable() && mod.supportsOnDeviceRecognition();
  } catch {
    return false;
  }
}

const engineNow = () => chooseEngine({
  ...tinyState(),
  platformReady: PLATFORM_SPEECH_VERIFIED_OFFLINE && platformReady(),
  verified: PLATFORM_SPEECH_VERIFIED_OFFLINE,
});

/** null once the microphone may be used. A first grant is `asked`: the dialog took the touch. */
async function askMicrophone(): Promise<DictationProblem | null> {
  try {
    const mic = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    if (await PermissionsAndroid.check(mic)) return null;
    return await PermissionsAndroid.request(mic) === PermissionsAndroid.RESULTS.GRANTED ? 'asked' : 'denied';
  } catch {
    return 'failed';
  }
}

/**
 * Hold-to-talk dictation. Recognition runs on the device only: TinyASR with the downloaded voice pack, or the
 * platform recogniser once it is verified offline; with neither, talking is unavailable rather than falling back
 * to a server, because people say health details out loud (AGENTS.md rules 7 and 8). Audio is never saved and
 * transcripts are never logged.
 *
 * `problem` reports errors that arrive after listening started (the microphone taken by a call), so the caller
 * can stop showing "Listening…". Each one is a new object, so an effect sees repeats.
 */
export function useDictation(level: SharedValue<number>) {
  const [heard, setHeard] = useState('');
  const [problem, setProblem] = useState<{ kind: DictationProblem; seq: number } | null>(null);
  const [capped, setCapped] = useState(false); // the recording reached its longest; the words wait to be added
  const [lang, setLang] = useState<VoiceLang>('en');
  const seq = useRef(0);
  const tiny = useRef<ReturnType<typeof createTinySession> | null>(null);
  const via = useRef<'tinyasr' | 'platform'>('tinyasr'); // which recogniser holds the words
  const turn = useRef(0); // moves on finish and cancel, so a start still waiting does not open the microphone
  const words = useRef<Heard>(NOTHING_HEARD);
  const active = useRef(false); // a platform session is running or being restarted
  const stopping = useRef(false); // finish() or cancel() asked it to end
  const failed = useRef(false);
  const restarts = useRef(0);
  const options = useRef<Speech.ExpoSpeechRecognitionOptions>(OPTIONS);
  const waiting = useRef<((said: Said) => void) | null>(null);

  const quiet = () => level.set(withTiming(0, { duration: 120 }));
  const meter = (v: number) => level.set(withTiming(Math.min(1, Math.max(0, v)), { duration: 90 }));
  const report = (kind: DictationProblem) => {
    seq.current += 1;
    setProblem({ kind, seq: seq.current });
  };

  const settle = (sure = true) => {
    active.current = false;
    quiet();
    const w = waiting.current;
    waiting.current = null;
    const text = heardText(words.current);
    w?.({ text, sure: sure || !text });
  };

  useSpeechRecognitionEvent('result', e => {
    words.current = addResult(words.current, e.results[0]?.transcript ?? '', e.isFinal);
    setHeard(heardText(words.current));
  });
  useSpeechRecognitionEvent('volumechange', e => {
    meter(e.value / 10);
  });
  useSpeechRecognitionEvent('error', e => {
    const p = problemFor(e.error);
    if (!p || stopping.current) return; // the 'end' that follows decides what happens next
    failed.current = true;
    report(p);
  });
  useSpeechRecognitionEvent('end', () => {
    if (active.current && !stopping.current && !failed.current && restarts.current < MAX_RESTARTS && speech) {
      restarts.current += 1;
      try { speech.ExpoSpeechRecognitionModule.start(options.current); return; } catch { /* fall through and settle */ }
    }
    settle();
  });

  const startPlatform = async (spoken: VoiceLang, mine: number): Promise<DictationProblem | null> => {
    if (!speech) return 'unsupported';
    const mod = speech.ExpoSpeechRecognitionModule;
    try {
      const perm = await mod.getPermissionsAsync();
      if (!perm.granted) {
        if (!perm.canAskAgain) return 'denied';
        const asked = await mod.requestPermissionsAsync();
        return asked.granted ? 'asked' : 'denied';
      }
      if (mine !== turn.current) return null;
      words.current = NOTHING_HEARD;
      stopping.current = false;
      failed.current = false;
      restarts.current = 0;
      active.current = true;
      options.current = { ...OPTIONS, lang: spoken === 'ru' ? 'ru-RU' : 'en-US' };
      mod.start(options.current);
      return null;
    } catch {
      active.current = false;
      return 'failed';
    }
  };

  /** Loads the model ahead of the first words. */
  const prepare = () => {
    try {
      if (engineNow() === 'tinyasr') asr?.prepare();
    } catch {
      // `start` reports what is wrong.
    }
  };

  /** Starts listening. Returns why it could not, or null once the microphone is open. */
  const start = async (): Promise<DictationProblem | null> => {
    if (Platform.OS === 'web') return 'unsupported';
    turn.current += 1;
    const mine = turn.current;
    const spoken = voiceLangFor(useStore.getState().voiceLang, deviceLocale());
    setLang(spoken);
    setHeard('');
    setCapped(false);
    const engine = engineNow();
    if (engine === 'none') { recordVoiceError('no_pack'); return 'no_pack'; }
    via.current = engine;
    if (engine === 'platform') return startPlatform(spoken, mine);
    if (!asr) { recordVoiceError('no_module'); return 'no_pack'; }
    const refused = await askMicrophone();
    if (refused) { recordVoiceError(`mic:${refused}`); return refused; }
    if (mine !== turn.current) return null;
    tiny.current ??= createTinySession(asr, {
      heard: setHeard,
      level: meter,
      problem: p => { quiet(); report(p); },
      cap: () => { quiet(); setCapped(true); },
    });
    return tiny.current.start(spoken);
  };

  /** Stops listening and resolves with everything heard, waiting briefly for the last words. */
  const finish = (): Promise<Said> => {
    turn.current += 1;
    if (!active.current) {
      quiet();
      if (via.current === 'tinyasr' && tiny.current) return tiny.current.finish();
      return Promise.resolve({ text: heardText(words.current), sure: true });
    }
    return new Promise(resolve => {
      stopping.current = true;
      waiting.current = resolve;
      speech?.ExpoSpeechRecognitionModule.stop();
      setTimeout(() => { if (waiting.current === resolve) settle(false); }, 1500);
    });
  };

  /** Stops listening and drops what was heard. */
  const cancel = () => {
    turn.current += 1;
    tiny.current?.cancel();
    stopping.current = true;
    waiting.current = null;
    words.current = NOTHING_HEARD;
    setHeard('');
    setCapped(false);
    if (active.current) speech?.ExpoSpeechRecognitionModule.abort();
    active.current = false;
    quiet();
  };

  return { heard, problem, capped, lang, prepare, start, finish, cancel };
}
