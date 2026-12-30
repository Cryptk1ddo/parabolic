import { describe, expect, it } from 'vitest';
import { fromWall } from '@parabolic/shared';
import { parseVoice, readWhenEn, type VoiceIntent } from '../src';

const TZ = 'Europe/Rome';
/** Tuesday 20 October 2026, 09:00 in Rome. The clocks go back on Sunday 25 October. */
const NOW = fromWall(2026, 10, 20, 9, 0, TZ);
const c = { now: NOW, tz: TZ };
const at = (day: number, h = 0, m = 0) => fromWall(2026, 10, day, h, m, TZ);
const en = (s: string) => parseVoice(s, 'en', c);
const ru = (s: string) => parseVoice(s, 'ru', c);
const day = (d: number, minute: number | null = null, exact = false) => ({ day: at(d), minute, exact });

describe('the example sentences from the product spec', () => {
  it.each<[string, 'en' | 'ru', Partial<VoiceIntent> & Record<string, unknown>]>([
    ['add call Sam tomorrow', 'en', { kind: 'capture', text: 'call Sam tomorrow' }],
    ['write report', 'en', { kind: 'capture', text: 'write report' }],
    ['добавь позвонить Саше завтра в 15:00', 'ru', { kind: 'capture', text: 'позвонить Саше завтра в 15:00' }],
    ['move budget review to Friday', 'en', { kind: 'move', target: 'budget review', when: { ...day(23), label: 'Friday' } }],
    ['перенеси отчёт на послезавтра в 15:00', 'ru', { kind: 'move', target: 'отчёт', when: { ...day(22, 900, true), label: 'Thursday at 15:00' } }],
    ['start focus on budget review', 'en', { kind: 'focus', target: 'budget review' }],
    ['начни фокус на отчёте', 'ru', { kind: 'focus', target: 'отчёте' }],
    ['carry budget review to tomorrow', 'en', { kind: 'carry', target: 'budget review' }],
    ['отложи отчёт до завтра', 'ru', { kind: 'carry', target: 'отчёт' }],
  ])('%s', (text, lang, expected) => {
    expect(parseVoice(text, lang, c)).toMatchObject(expected);
  });
});

describe('speech as a recogniser writes it', () => {
  it.each<[string, 'en' | 'ru', Record<string, unknown>]>([
    ['Move call mom to tomorrow at 3 PM.', 'en', { kind: 'move', target: 'call mom', when: day(21, 900, true) }],
    ['Move call mom, to tomorrow', 'en', { kind: 'move', target: 'call mom', when: day(21) }],
    ['MOVE, call mom to tomorrow, at 3 p.m.', 'en', { kind: 'move', target: 'call mom', when: day(21, 900, true) }],
    ['Move plan trip to Rome to Friday', 'en', { kind: 'move', target: 'plan trip to Rome' }],
    ['move to-do list to Friday', 'en', { kind: 'move', target: 'to-do list' }],
    ['Carry budget review over to tomorrow.', 'en', { kind: 'carry', target: 'budget review' }],
    ['Start focus on, Budget review!', 'en', { kind: 'focus', target: 'Budget review' }],
    ['Перенеси отчёт на завтра утром', 'ru', { kind: 'move', target: 'отчёт', when: day(21, 540) }],
    ['перенесите отчет на пятницу.', 'ru', { kind: 'move', target: 'отчет', when: day(23) }],
    ['Перенести отчёт, на завтра, в три часа', 'ru', { kind: 'move', target: 'отчёт', when: day(21, 900, true) }],
    ['Перенеси встречу на пятницу на 15:00', 'ru', { kind: 'move', target: 'встречу', when: day(23, 900, true) }],
    ['Перенеси билеты на пятницу на завтра', 'ru', { kind: 'move', target: 'билеты на пятницу', when: day(21) }],
    ['Отложить отчёт до завтра.', 'ru', { kind: 'carry', target: 'отчёт' }],
    ['Отложи отчёт на завтра', 'ru', { kind: 'carry', target: 'отчёт' }],
    ['move budget review to Friday', 'ru', { kind: 'move', target: 'budget review' }],
    ['перенеси отчёт на завтра', 'en', { kind: 'move', target: 'отчёт' }],
    ['перенеси budget review на завтра', 'en', { kind: 'move', target: 'budget review' }],
  ])('%s', (text, lang, expected) => {
    expect(parseVoice(text, lang, c)).toMatchObject(expected);
  });
});

describe('capture', () => {
  it.each<[string, string]>([
    ['Add milk to the list', 'milk to the list'],
    ['Add task: Call Sam.', 'Call Sam'],
    ['add tasks for Monday', 'tasks for Monday'],
    ['Добавь задачу, Купить молоко.', 'Купить молоко'],
    ['Принеси документы', 'Принеси документы'],
    ['Buy bread and move the car', 'Buy bread and move the car'],
    ['', ''],
    [' ...?! ', ''],
    ['add', ''],
  ])('%j', (text, expected) => {
    expect(en(text)).toEqual({ kind: 'capture', text: expected });
  });
});

describe('problems', () => {
  it.each<[string, 'en' | 'ru', string]>([
    ['Remove old photos', 'en', 'unsupported'],
    ['delete budget review', 'en', 'unsupported'],
    ['Удали отчёт', 'ru', 'unsupported'],
    ['Move the sofa to the garage', 'en', 'bad_when'],
    ['Move budget review', 'en', 'no_when'],
    ['Move to Friday', 'en', 'no_target'],
    ['Move', 'en', 'no_target'],
    ['start focus', 'en', 'no_target'],
    ['Перенеси на завтра', 'ru', 'no_target'],
    ['carry budget review to Friday', 'en', 'bad_when'],
    ['carry budget review', 'en', 'no_when'],
    ['отложи отчёт до пятницы', 'ru', 'bad_when'],
    ['Перенеси отчёт на завтра на 30 минут', 'ru', 'bad_when'],
    ['Перенеси отчёт на полтретьего', 'ru', 'bad_when'],
    ['Move A to Friday and start focus on B', 'en', 'many'],
    ['перенеси отчёт на завтра и начни фокус на почте', 'ru', 'many'],
  ])('%s → %s', (text, lang, problem) => {
    expect(parseVoice(text, lang, c)).toEqual({ kind: 'problem', problem, text });
  });

  it.each<[string, 'en' | 'ru', string, string]>([
    ['Иринеси позвонит маме на завтра в три часа.', 'ru', 'перенеси позвонит маме на завтра в три часа', 'move'],
    ['Movie budget review to Friday', 'en', 'move budget review to Friday', 'move'],
    ['отложу отчёт до завтра', 'ru', 'отложи отчёт до завтра', 'carry'],
  ])('asks about a misheard verb: %s', (text, lang, meant, kind) => {
    expect(parseVoice(text, lang, c)).toEqual({ kind: 'problem', problem: 'unsure', text, meant });
    expect(parseVoice(meant, lang, c).kind).toBe(kind);
  });
});

describe('readWhenEn', () => {
  it.each<[string, number, number | null, boolean, string]>([
    ['today', 20, null, false, 'today'],
    ['the day after tomorrow', 22, null, false, 'Thursday'],
    ['on Friday at three', 23, 900, true, 'Friday at 15:00'],
    ['next Friday', 30, null, false, 'Fri 30 Oct'],
    ['Tuesday', 27, null, false, 'Tue 27 Oct'],
    ['Sunday at 3', 25, 900, true, 'Sunday at 15:00'],
    ['3 pm tomorrow', 21, 900, true, 'tomorrow at 15:00'],
    ['tomorrow morning', 21, 540, false, 'tomorrow at 09:00'],
    ['tomorrow afternoon', 21, 840, false, 'tomorrow at 14:00'],
    ['this evening', 20, 1140, false, 'today at 19:00'],
    ['tomorrow evening at 8', 21, 1200, true, 'tomorrow at 20:00'],
    ['tomorrow at 7 in the morning', 21, 420, true, 'tomorrow at 07:00'],
    ['8:30', 21, 510, true, 'tomorrow at 08:30'],
  ])('%s', (text, d, minute, exact, label) => {
    expect(readWhenEn(text, c)).toEqual({ day: at(d), minute, exact, label });
  });

  it.each(['', 'the garage', 'Friday please', '30 minutes', '5', 'at', 'at 25', 'tomorrow and Friday'])('does not read %j', text => {
    expect(readWhenEn(text, c)).toBeNull();
  });

  it('gives a move to a weekday the same day in both languages', () => {
    expect(en('Move X to Tuesday')).toMatchObject({ when: { day: at(27) } });
    expect(ru('Перенеси отчёт на вторник')).toMatchObject({ when: { day: at(27) } });
  });
});

describe('any text', () => {
  it('never throws and never acts on an empty target', () => {
    const bits = [
      'move', 'carry', 'start focus on', 'add', 'task', 'delete', 'and', 'to', 'over', 'tomorrow', 'Friday', 'at', '3', 'pm', '15:00',
      'перенеси', 'отложи', 'начни фокус на', 'добавь', 'на', 'до', 'и', 'завтра', 'пятницу', 'в', 'часа', 'минут', 'Иринеси', 'movie',
      'отчёт', 'report', 'the', ',', '.', '?', '—', '«', '"', ' ', '\n', '🙂', '99999',
    ];
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const started = performance.now();
    for (let i = 0; i < 1000; i++) {
      const text = Array.from({ length: random(9) }, () => bits[random(bits.length)]).join(random(5) ? ' ' : '');
      const intent = parseVoice(text, i % 2 ? 'en' : 'ru', c);
      if (intent.kind === 'move' || intent.kind === 'focus' || intent.kind === 'carry') expect(intent.target).toMatch(/[\p{L}\p{N}]/u);
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
