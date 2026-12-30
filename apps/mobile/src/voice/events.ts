/** Reads the engine's event JSON (docs/asr/tinyasr.h) into the words heard so far. */

export interface Words { done: string; live: string }

type Record_ = Record<string, unknown>;
const isRecord = (v: unknown): v is Record_ => typeof v === 'object' && v !== null;

/** Adds `words` after `text`, one space apart unless a word says it joins the one before. Malformed words are skipped. */
function append(text: string, words: unknown): string {
  if (!Array.isArray(words)) return text;
  let out = text;
  for (const w of words) {
    if (!isRecord(w) || typeof w.text !== 'string') continue;
    out += out && w.join !== true ? ` ${w.text}` : w.text;
  }
  return out;
}

export function applyEvents(w: Words, json: string): Words {
  let events: unknown;
  try {
    events = JSON.parse(json);
  } catch {
    return w;
  }
  if (!Array.isArray(events)) return w;
  let next = w;
  for (const e of events) {
    if (!isRecord(e)) continue;
    if (e.type === 'commit' && Array.isArray(e.words)) next = { ...next, done: append(next.done, e.words) };
    else if (e.type === 'replace' && Array.isArray(e.words)) next = { ...next, done: append('', e.words) };
    else if (e.type === 'partial') next = { ...next, live: append(append('', e.open), e.tail) };
  }
  return next;
}
