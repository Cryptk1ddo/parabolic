import { describe, expect, it } from 'vitest';
import { voiceLangFor } from '../src/voice/language';

describe('voice language', () => {
  it('starts as Russian on a Russian phone and English anywhere else', () => {
    expect(voiceLangFor(null, 'ru-RU')).toBe('ru');
    expect(voiceLangFor(null, 'ru')).toBe('ru');
    expect(voiceLangFor(null, 'it-IT')).toBe('en');
    expect(voiceLangFor(null, 'en-GB')).toBe('en');
  });

  it('keeps what the person chose', () => {
    expect(voiceLangFor('en', 'ru-RU')).toBe('en');
    expect(voiceLangFor('ru', 'it-IT')).toBe('ru');
  });
});
