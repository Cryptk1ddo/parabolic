import { describe, expect, it } from 'vitest';
import { applyEvents } from '../src/voice/events';
import { NOTHING_HEARD, addResult, heardText, problemFor } from '../src/voice/transcript';

describe('dictation transcript', () => {
  it('shows the phrase in progress after the words already settled', () => {
    let h = addResult(NOTHING_HEARD, 'call the', false);
    h = addResult(h, 'call the dentist', true);
    h = addResult(h, 'about thurs', false);
    expect(heardText(h)).toBe('call the dentist about thurs');
  });

  it('keeps every settled phrase when the recogniser restarts after a pause', () => {
    let h = addResult(NOTHING_HEARD, 'call the dentist', true);
    h = addResult(h, 'about Thursday', true);
    expect(heardText(h)).toBe('call the dentist about Thursday');
  });

  it('starts empty', () => {
    expect(heardText(NOTHING_HEARD)).toBe('');
  });
});

describe('problemFor', () => {
  it('treats silence and our own abort as a normal end, not a problem', () => {
    expect(problemFor('no-speech')).toBeNull();
    expect(problemFor('speech-timeout')).toBeNull();
    expect(problemFor('aborted')).toBeNull();
  });

  it('names a missing language pack and a refused microphone', () => {
    expect(problemFor('language-not-supported')).toBe('language');
    expect(problemFor('not-allowed')).toBe('denied');
  });

  it('reports anything else as a failure to keep listening', () => {
    expect(problemFor('audio-capture')).toBe('failed');
    expect(problemFor('something-new')).toBe('failed');
  });
});

describe('applyEvents', () => {
  const empty = { done: '', live: '' };
  const words = (...t: string[]) => t.map(text => ({ text }));
  const apply = (w: { done: string; live: string }, ...events: unknown[]) => applyEvents(w, JSON.stringify(events));

  it('appends commits', () => {
    const w = apply(empty, { type: 'commit', words: words('call', 'the') });
    expect(apply(w, { type: 'commit', words: words('dentist') }).done).toBe('call the dentist');
  });

  it('replaces the last partial with the next one', () => {
    const w = apply(empty, { type: 'partial', open: words('call'), tail: words('the') });
    expect(w.live).toBe('call the');
    expect(apply(w, { type: 'partial', open: [], tail: words('dentist') })).toEqual({ done: '', live: 'dentist' });
  });

  it('attaches a joining word without a space', () => {
    expect(apply(empty, { type: 'commit', words: [{ text: 'e' }, { text: '-mail', join: true }] }).done).toBe('e-mail');
    expect(apply({ done: 'e', live: '' }, { type: 'commit', words: [{ text: '-mail', join: true }] }).done).toBe('e-mail');
  });

  it('swaps all committed words on replace', () => {
    expect(apply({ done: 'call dentist', live: '' }, { type: 'replace', words: words('Call', 'the', 'dentist.') }).done).toBe('Call the dentist.');
  });

  it('changes nothing on end of turn, unknown events, malformed words, an empty list or broken JSON', () => {
    const w = { done: 'a', live: 'b' };
    expect(apply(w, { type: 'eou', at: 3, p: 0.9 })).toEqual(w);
    expect(apply(w, { type: 'language' }, null, 4, { type: 'commit' })).toEqual(w);
    expect(apply(w, { type: 'commit', words: [null, {}, { text: 7 }] })).toEqual(w);
    expect(applyEvents(w, '[]')).toBe(w);
    expect(applyEvents(w, '[{')).toBe(w);
    expect(applyEvents(w, '{}')).toBe(w);
  });
});
