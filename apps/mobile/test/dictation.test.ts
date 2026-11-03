import { describe, expect, it } from 'vitest';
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
