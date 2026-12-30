import { describe, expect, it } from 'vitest';
import { fromWall } from '@parabolic/shared';
import { numberRu, parseCapture, parseCaptureRu, readWhenRu } from '../src';

const TZ = 'Europe/Rome';
/** Tuesday 20 October 2026, 09:00 in Rome. The clocks go back on Sunday 25 October. */
const NOW = fromWall(2026, 10, 20, 9, 0, TZ);
const at = (month: number, day: number, h = 0, m = 0) => fromWall(2026, month, day, h, m, TZ);
const parse = (s: string, now = NOW) => parseCaptureRu(s, { now, tz: TZ });
const when = (s: string, now = NOW) => readWhenRu(s, { now, tz: TZ });

describe('days and times said in Russian', () => {
  it.each([
    ['Позвонить маме завтра', 'Позвонить маме', at(10, 21), 'tomorrow', false],
    ['Позвонить маме завтра в три часа', 'Позвонить маме', at(10, 21, 15), 'tomorrow at 15:00', true],
    ['Встреча с Аней послезавтра в 15:00', 'Встреча с Аней', at(10, 22, 15), 'Thursday at 15:00', true],
    ['Сдать отчёт в пятницу', 'Сдать отчёт', at(10, 23), 'Friday', false],
    ['Сдать отчёт во вторник', 'Сдать отчёт', at(10, 27), 'Tue 27 Oct', false],
    ['Написать Саре в следующий понедельник', 'Написать Саре', at(10, 26), 'Monday', false],
    ['Купить молоко в 15 00', 'Купить молоко', at(10, 20, 15), 'today at 15:00', true],
    ['Купить молоко в 15.00', 'Купить молоко', at(10, 20, 15), 'today at 15:00', true],
    ['Купить молоко в 15', 'Купить молоко', at(10, 20, 15), 'today at 15:00', true],
    ['Купить молоко в пятнадцать часов', 'Купить молоко', at(10, 20, 15), 'today at 15:00', true],
    ['Купить молоко в пятнадцать тридцать', 'Купить молоко', at(10, 20, 15, 30), 'today at 15:30', true],
    ['Купить молоко в двадцать один час', 'Купить молоко', at(10, 20, 21), 'today at 21:00', true],
    ['Купить молоко в 15 часов 30 минут', 'Купить молоко', at(10, 20, 15, 30), 'today at 15:30', true],
    ['Зарядка завтра в 7 утра', 'Зарядка', at(10, 21, 7), 'tomorrow at 07:00', true],
    ['Зарядка в 7 вечера', 'Зарядка', at(10, 20, 19), 'today at 19:00', true],
    ['Обед в 2 часа дня', 'Обед', at(10, 20, 14), 'today at 14:00', true],
    ['Обед в час', 'Обед', at(10, 20, 13), 'today at 13:00', true],
    ['Обед в час дня', 'Обед', at(10, 20, 13), 'today at 13:00', true],
    ['Обед в полдень', 'Обед', at(10, 20, 12), 'today at 12:00', true],
    ['Бэкап в полночь', 'Бэкап', at(10, 21), 'tomorrow at 00:00', true],
    ['Бэкап завтра в 12 ночи', 'Бэкап', at(10, 21), 'tomorrow at 00:00', true],
    ['Почитать сегодня вечером', 'Почитать', at(10, 20, 19), 'today at 19:00', true],
    ['Почитать завтра вечером в 8', 'Почитать', at(10, 21, 20), 'tomorrow at 20:00', true],
    ['Оплатить счёт 12 ноября', 'Оплатить счёт', at(11, 12), 'Thu 12 Nov', false],
    ['Позвонить маме завтра.', 'Позвонить маме', at(10, 21), 'tomorrow', false],
    ['Убраться на выходных', 'Убраться', at(10, 24), 'this weekend', false],
    ['Начать курс на следующей неделе', 'Начать курс', at(10, 26), 'next week', false],
    ['Разобрать почту через 3 дня', 'Разобрать почту', at(10, 23), 'Friday', false],
  ])('%s', (text, title, day, whenLabel, whenHasTime) => {
    expect(parse(text)).toMatchObject({ title, when: day, whenLabel, whenHasTime, deadline: null, minutes: null });
  });
});

describe('lengths said in Russian', () => {
  it.each([
    ['Прочитать статью на полчаса', 'Прочитать статью', 30],
    ['Уборка полтора часа', 'Уборка', 90],
    ['Уборка на два часа', 'Уборка', 120],
    ['Уборка на 1 час 30 минут', 'Уборка', 90],
    ['Уборка на час', 'Уборка', 60],
    ['Уборка 45 мин', 'Уборка', 45],
    ['Уборка 1,5 часа', 'Уборка', 90],
    ['Уборка на двадцать пять минут', 'Уборка', 25],
  ])('%s', (text, title, minutes) => {
    expect(parse(text)).toMatchObject({ title, minutes, when: null });
  });

  it('reads a length beside a part of the day', () => {
    expect(parse('Написать план завтра утром на 30 минут')).toMatchObject({ title: 'Написать план', when: at(10, 21, 9), minutes: 30 });
  });

  it('reads "в два часа" as a time, not a length', () => {
    expect(parse('Уборка в два часа')).toMatchObject({ title: 'Уборка', when: at(10, 20, 14), minutes: null });
  });
});

describe('deadlines said in Russian', () => {
  it.each([
    ['Сдать отчёт до пятницы', at(10, 23, 18), 'Friday'],
    ['Сдать отчёт к пятнице', at(10, 23, 18), 'Friday'],
    ['Сдать отчёт к 15:00', at(10, 20, 15), 'today 15:00'],
    ['Сдать отчёт завтра к 15:00', at(10, 21, 15), 'tomorrow 15:00'],
    ['Сдать отчёт до пятницы в 12:00', at(10, 23, 12), 'Friday 12:00'],
    ['Сдать отчёт к 8 утра', at(10, 21, 8), 'tomorrow 08:00'],
    ['Сдать отчёт до конца недели', at(10, 23, 18), 'end of the week'],
    ['Сдать отчёт до 12 ноября', at(11, 12, 18), 'Thu 12 Nov'],
  ])('%s', (text, deadline, deadlineLabel) => {
    expect(parse(text)).toMatchObject({ title: 'Сдать отчёт', deadline, deadlineLabel, when: null });
  });
});

describe('repeats said in Russian', () => {
  it.each([
    ['Зал каждый понедельник', 'Зал', { every: 'week', weekday: 1 }, at(10, 26)],
    ['Зал по средам', 'Зал', { every: 'week', weekday: 3 }, at(10, 21)],
    ['Зарядка каждый день', 'Зарядка', { every: 'day' }, null],
    ['Зарядка по будням', 'Зарядка', { every: 'weekday' }, null],
    ['Обзор каждую неделю', 'Обзор', { every: 'week', weekday: 2 }, null],
  ])('%s', (text, title, repeat, day) => {
    expect(parse(text)).toMatchObject({ title, repeat, when: day });
  });
});

describe('words that only look like dates', () => {
  it.each([
    'Позвонить через 2 часа',
    'Позвонить через 1 час 30 минут',
    'Прочитать «Понедельник начинается в субботу»',
    'Прочитать "Завтра в 15:00"',
    'Завтрак с Олей',
    'Купить 3 билета',
    'Написать 2 письма',
    'Марта позвонить',
    'Собрание в Праге',
    'Встреча в 5 корпусе',
    'Увеличить охват в 3 раза',
    'Настроить среду',
    'Поздравить с днём рождения',
    'Разобрать отчёт за пятницу',
    'Купить гараж',
    'Убраться до выходных',
    'Спросить про 31 февраля',
  ])('%s', text => {
    expect(parse(text)).toMatchObject({ title: text, when: null, deadline: null, minutes: null, repeat: null });
  });
});

describe('spelling and calls', () => {
  it('reads decomposed й and ё the same', () => {
    const text = 'Сдать отчёт в следующий понедельник';
    expect(parse(text.normalize('NFD'))).toEqual(parse(text));
    expect(parse(text).title).toBe('Сдать отчёт');
  });

  it('notices a phone call', () => {
    expect(parse('Позвонить маме').call).toBe(true);
    expect(parse('Звонок в банк').call).toBe(true);
    expect(parse('Написать сценарий звонка').call).toBe(false);
  });

  it('is picked by parseCapture for Cyrillic text', () => {
    expect(parseCapture('Позвонить маме завтра', { now: NOW, tz: TZ })).toEqual(parse('Позвонить маме завтра'));
  });
});

describe('the clock change weekends', () => {
  it('puts "завтра в 9 утра" at 09:00 on the 25-hour day', () => {
    expect(parse('Бег завтра в 9 утра', at(10, 24, 20)).when).toBe(at(10, 25, 9));
  });

  it('puts "завтра в 9 утра" at 09:00 on the 23-hour day', () => {
    expect(parse('Бег завтра в 9 утра', at(3, 28, 20)).when).toBe(at(3, 29, 9));
  });
});

describe('readWhenRu', () => {
  it.each([
    ['завтра в три часа', at(10, 21), 900, true],
    ['послезавтра в 15:00', at(10, 22), 900, true],
    ['пятницу', at(10, 23), null, false],
    ['среду', at(10, 21), null, false],
    ['следующий понедельник', at(10, 26), null, false],
    ['завтра утром', at(10, 21), 540, false],
    ['завтра днём', at(10, 21), 840, false],
    ['вечером', at(10, 20), 1140, false],
    ['15:00', at(10, 20), 900, true],
    ['8:00', at(10, 21), 480, true],
    ['12 ноября', at(11, 12), null, false],
    ['Завтра.', at(10, 21), null, false],
  ])('%s', (text, day, minute, exact) => {
    expect(when(text)).toMatchObject({ day, minute, exact });
  });

  it('labels in English', () => {
    expect(when('завтра в 15:00')?.label).toBe('tomorrow at 15:00');
  });

  it.each(['завтра на 30 минут', 'гараж', 'Рим', 'на 3 часа', 'в 5 корпусе', 'до пятницы', ''])('rejects "%s"', text => {
    expect(when(text)).toBeNull();
  });
});

describe('numberRu', () => {
  it.each([
    ['0', 0], ['59', 59], ['три', 3], ['трёх', 3], ['пятнадцать', 15], ['двадцать один', 21], ['пятьдесят девять', 59],
    ['ноль', 0], ['60', null], ['гараж', null], ['двадцать пятнадцать', null], ['', null],
  ])('%s', (words, n) => {
    expect(numberRu(words)).toBe(n);
  });
});

describe('random sentences', () => {
  it('never throws and never returns a longer title', () => {
    const bits = [
      'завтра', 'послезавтра', 'сегодня', 'в', 'во', 'на', 'до', 'к', 'через', 'пятницу', 'понедельник', 'среду', 'каждый',
      'по', 'средам', 'утром', 'вечера', 'дня', 'ночи', 'час', 'часа', 'минут', 'полчаса', 'полтора', 'двадцать', 'один',
      'три', '2', '15', '00', '15:00', '15.00', '31', 'февраля', 'ноября', 'следующий', 'неделю', 'конца', 'недели',
      '«', '»', '"', ',', '.', '-', 'отчёт', 'й'.normalize('NFD'), 'buy', '  ',
    ];
    let seed = 42;
    const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let i = 0; i < 600; i++) {
      const text = Array.from({ length: 1 + next(8) }, () => bits[next(bits.length)]).join(next(5) === 0 ? '' : ' ');
      expect(parse(text).title.length, text).toBeLessThanOrEqual(text.length);
      expect(() => when(text), text).not.toThrow();
    }
  });
});

describe('mixed scripts', () => {
  const read = (s: string) => parseCapture(s, { now: NOW, tz: TZ });

  it('still reads English dates around a Russian name', () => {
    const p = read('Call Аня tomorrow at 3pm');
    expect([p.title, p.when]).toEqual(['Call Аня', at(10, 21, 15)]);
  });

  it('reads Russian dates around an English word', () => {
    const p = read('Review PR завтра');
    expect([p.title, p.when]).toEqual(['Review PR', at(10, 21)]);
  });
});
