/** Where speech goes: a task to write goes to Capture, a command or a problem to the preview sheet. Nothing is written here. */
import { parseVoice, type ParseContext } from '@parabolic/capture';
import { dictatedTitle } from '../state/fab-hold';
import type { VoiceLang } from './language';
import type { Said } from './tinyasr-session';

export type Route = { to: 'capture'; title: string; check: boolean } | { to: 'voice-action' } | { to: 'nothing' };

export function routeFor(said: Said, lang: VoiceLang, c: ParseContext): Route {
  const intent = parseVoice(said.text, lang, c);
  if (intent.kind !== 'capture') return { to: 'voice-action' };
  const title = dictatedTitle(intent.text);
  return title ? { to: 'capture', title, check: !said.sure } : { to: 'nothing' };
}
