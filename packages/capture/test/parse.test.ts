import { describe, expect, it } from 'vitest';
import { fromWall } from '@parabolic/shared';
import { parseCapture, resolveTime } from '../src';

const TZ = 'Europe/Rome';
/** Tuesday 20 October 2026, 09:00 in Rome. The clocks go back on Sunday 25 October. */
const NOW = fromWall(2026, 10, 20, 9, 0, TZ);
const at = (month: number, day: number, h: number, m = 0) => fromWall(2026, month, day, h, m, TZ);
const parse = (s: string, now = NOW) => parseCapture(s, { now, tz: TZ });

describe('lengths', () => {
  it.each([
    ['Call the dentist, 15 min', 'Call the dentist', 15],
    ['Prepare the board deck for 3 hours', 'Prepare the board deck', 180],
    ['Write notes 1h30', 'Write notes', 90],
    ['Stretch half an hour', 'Stretch', 30],
    ['Plan the week 2.5 hours', 'Plan the week', 150],
    ['Review the contract 45m', 'Review the contract', 45],
    ['Read the paper for an hour and a half', 'Read the paper', 90],
    ['Buy milk', 'Buy milk', null],
    ['Do nothing for 900 min', 'Do nothing', null],
  ])('%s', (text, title, minutes) => {
    expect(parse(text)).toMatchObject({ title, minutes });
  });
});

describe('deadlines', () => {
  it.each([
    ['Send the report by Friday', 'Send the report', at(10, 23, 18), 'Friday'],
    ['Send the report before Friday', 'Send the report', at(10, 23, 18), 'Friday'],
    ['Pay rent by tomorrow', 'Pay rent', at(10, 21, 18), 'tomorrow'],
    ['Reply due Tuesday', 'Reply', at(10, 20, 18), 'today'],
    ['Reply by tonight', 'Reply', at(10, 20, 18), 'today'],
    ['File taxes by next Friday', 'File taxes', at(10, 30, 18), 'Fri 30 Oct'],
    ['Submit the form by 3pm', 'Submit the form', at(10, 20, 15), 'today 15:00'],
    ['Submit the form by 8am', 'Submit the form', at(10, 21, 8), 'tomorrow 08:00'],
    ['Book flights by Friday 15:00', 'Book flights', at(10, 23, 15), 'Friday 15:00'],
    ['Finish the draft by end of the week', 'Finish the draft', at(10, 23, 18), 'end of the week'],
    ['Ship the release due next week', 'Ship the release', at(10, 30, 18), 'next week'],
    ['Renew the passport by 12 Nov', 'Renew the passport', at(11, 12, 18), 'Thu 12 Nov'],
    ['Pay the invoice by the 15th', 'Pay the invoice', at(11, 15, 18), 'Sun 15 Nov'],
    ['Send the card by Dec 1st', 'Send the card', at(12, 1, 18), 'Tue 1 Dec'],
    ['Clean the flat by this weekend', 'Clean the flat', at(10, 25, 18), 'this weekend'],
  ])('%s', (text, title, deadline, deadlineLabel) => {
    expect(parse(text)).toMatchObject({ title, deadline, deadlineLabel });
  });

  it('rolls a date that has passed this year into next year', () => {
    expect(parse('Plan the trip by 3 March').deadline).toBe(fromWall(2027, 3, 3, 18, 0, TZ));
  });

  it('leaves an impossible date in the title', () => {
    expect(parse('Ask about 31 Feb by Friday')).toMatchObject({ title: 'Ask about 31 Feb', deadlineLabel: 'Friday' });
  });
});

describe('when to do it', () => {
  it.each([
    ['Call mum tomorrow', 'Call mum', at(10, 21, 0), 'tomorrow', false],
    ['Tomorrow for an hour: tidy the garage', 'tidy the garage', at(10, 21, 0), 'tomorrow', false],
    ['Gym tomorrow at 7am', 'Gym', at(10, 21, 7), 'tomorrow at 07:00', true],
    ['Call the bank at 3', 'Call the bank', at(10, 20, 15), 'today at 15:00', true],
    ['Stand-up notes at 8:30', 'Stand-up notes', at(10, 21, 8, 30), 'tomorrow at 08:30', true],
    ['Water the plants on Friday', 'Water the plants', at(10, 23, 0), 'Friday', false],
    ['Write to Sara next Monday', 'Write to Sara', at(10, 26, 0), 'Monday', false],
    ['Lunch with Ana Thursday', 'Lunch with Ana', at(10, 22, 0), 'Thursday', false],
    ['Clear the inbox in 3 days', 'Clear the inbox', at(10, 23, 0), 'Friday', false],
    ['Start the course next week', 'Start the course', at(10, 26, 0), 'next week', false],
    ['Read tonight', 'Read', at(10, 20, 19), 'today at 19:00', true],
  ])('%s', (text, title, when, whenLabel, whenHasTime) => {
    expect(parse(text)).toMatchObject({ title, when, whenLabel, whenHasTime });
  });

  it('keeps a weekday that is part of the title', () => {
    expect(parse('Read Monday notes')).toMatchObject({ title: 'Read Monday notes', when: null });
  });

  it('reads a deadline and a time to do it in one sentence', () => {
    expect(parse('Draft the brief tomorrow at 10, 45 min, by Friday')).toMatchObject({
      title: 'Draft the brief', minutes: 45, when: at(10, 21, 10), deadline: at(10, 23, 18), deadlineLabel: 'Friday',
    });
  });
});

describe('the clock change weekend', () => {
  const saturday = fromWall(2026, 10, 24, 20, 0, TZ);

  it('puts a Sunday deadline at 18:00 local after the clocks go back', () => {
    const p = parse('Pack by Sunday', saturday);
    expect(p.deadline).toBe(fromWall(2026, 10, 25, 18, 0, TZ));
    expect(p.deadline! - saturday).toBe(23 * 60 * 60 * 1000); // 22 wall hours plus the repeated hour
  });

  it('puts "tomorrow at 9" at 09:00 local on the 25-hour day', () => {
    expect(parse('Run tomorrow at 9am', saturday).when).toBe(fromWall(2026, 10, 25, 9, 0, TZ));
  });
});

describe('times', () => {
  it.each([
    ['3pm', 15 * 60], ['3:30pm', 15 * 60 + 30], ['12am', 0], ['12pm', 12 * 60], ['15:00', 15 * 60], ['9.30', 9 * 60 + 30],
    ['noon', 12 * 60], ['3', 15 * 60], ['9', 9 * 60], ['25:00', null], ['13pm', null], ['9:75', null],
  ])('%s', (s, minutes) => {
    expect(resolveTime(s)).toBe(minutes);
  });
});

describe('calls', () => {
  it('notices a phone call', () => {
    expect(parse('Call the dentist tomorrow').call).toBe(true);
    expect(parse('Write the call script').call).toBe(false);
  });
});

describe('repeats', () => {
  it.each([
    ['Stretch every day', 'Stretch', { every: 'day' }],
    ['Check email daily, 15 min', 'Check email', { every: 'day' }],
    ['Stand-up prep every weekday', 'Stand-up prep', { every: 'weekday' }],
    ['Weekly review', 'review', { every: 'week', weekday: 2 }],
    ['Gym every Monday at 7am', 'Gym', { every: 'week', weekday: 1 }],
    ['Call grandma each Sunday', 'Call grandma', { every: 'week', weekday: 0 }],
    ['Bins out on Thursdays', 'Bins out', { every: 'week', weekday: 4 }],
    ['Buy milk', 'Buy milk', null],
  ])('%s', (text, title, repeat) => {
    expect(parse(text)).toMatchObject({ title, repeat });
  });

  it('starts a weekly repeat on its coming day, or today when it is that day', () => {
    expect(parse('Gym every Monday')).toMatchObject({ when: at(10, 26, 0), whenLabel: 'Monday' });
    expect(parse('Team lunch every Tuesday')).toMatchObject({ when: at(10, 20, 0), whenLabel: 'today' });
    expect(parse('Gym every Monday at 7am')).toMatchObject({ when: at(10, 26, 7), whenLabel: 'Monday at 07:00', whenHasTime: true });
    expect(parse('Plan every Tuesday at 8am')).toMatchObject({ when: at(10, 27, 8) }); // today's 08:00 has passed
  });
});
