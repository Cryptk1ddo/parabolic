import { describe, expect, it } from 'vitest';
import { callLink, deviceRef, findLinks, openable, peopleOf, plainNotes, reminderText, repeatText, toEventDetail } from '../src/calendar/details';

const fmt = (d: Date) => d.toISOString().slice(0, 10);

describe('calendar event details', () => {
  it('finds the calendar event behind a timeline event, occurrence included', () => {
    expect(deviceRef('cal:812:1794006000000')).toEqual({ id: '812', start: 1794006000000 });
    expect(deviceRef('cal:AB:CD:42')).toEqual({ id: 'AB:CD', start: 42 });
    expect(deviceRef('ev-123')).toBeNull();
  });

  it('turns a Google Calendar HTML description into plain text, keeping link addresses', () => {
    const html = 'Agenda:<br><ul><li>Budget</li><li>Hiring &amp; plans</li></ul><p>Doc: <a href="https://docs.google.com/d/1">the doc</a></p>'
      + '<p>Mail <a href="mailto:sara@x.com">Sara</a> &#39;asap&#39;</p>';
    expect(plainNotes(html)).toBe("Agenda:\n• Budget\n• Hiring & plans\nDoc: the doc (https://docs.google.com/d/1)\nMail Sara 'asap'");
    expect(plainNotes(null)).toBe('');
    expect(plainNotes('Line one\r\n\r\n\r\n\r\nLine two')).toBe('Line one\n\nLine two');
  });

  it('finds the video call among the links, from the description or the location', () => {
    const links = findLinks('https://example.com/a.', 'Join: https://meet.google.com/abc-defg-hij', 'https://example.com/a.');
    expect(links).toEqual(['https://example.com/a', 'https://meet.google.com/abc-defg-hij']);
    expect(callLink(links)).toEqual({ service: 'Google Meet', url: 'https://meet.google.com/abc-defg-hij' });
    expect(callLink(['https://us02web.zoom.us/j/123?pwd=x'])?.service).toBe('Zoom');
    expect(callLink(['https://teams.microsoft.com/l/meetup-join/1'])?.service).toBe('Microsoft Teams');
    expect(callLink(['https://example.com'])).toBeNull();
  });

  it('says how an event repeats and when it reminds you', () => {
    expect(repeatText({ frequency: 'weekly' }, fmt)).toBe('Every week');
    expect(repeatText({ frequency: 'weekly', interval: 2, occurrence: 10 }, fmt)).toBe('Every 2 weeks, 10 times');
    expect(repeatText({ frequency: 'monthly', endDate: '2027-03-01T00:00:00Z' }, fmt)).toBe('Every month until 2027-03-01');
    expect(repeatText(null, fmt)).toBeNull();
    expect(reminderText(-10)).toBe('10 min before');
    expect(reminderText(-60)).toBe('1 h before');
    expect(reminderText(-1440)).toBe('1 day before');
    expect(reminderText(0)).toBe('At the start');
  });

  it('lists the organiser first, then you, then guests by their answer', () => {
    const people = peopleOf([
      { name: 'Zoe', email: 'zoe@x.com', status: 'declined' },
      { name: '', email: 'amy@x.com', status: 'pending' },
      { name: 'Me', email: 'me@x.com', status: 'accepted', isCurrentUser: true },
      { name: 'Bob', email: 'bob@x.com', status: 'accepted' },
      { name: 'Olga', email: 'olga@x.com', status: 'tentative' },
    ], 'olga@x.com');
    expect(people.map(p => `${p.name}:${p.rsvp}`)).toEqual(['Olga:maybe', 'Me:going', 'Bob:going', 'amy@x.com:waiting', 'Zoe:declined']);
    expect(people[0]!.organizer).toBe(true);
  });

  it('puts it together, with the call link as a button rather than a place', () => {
    const d = toEventDetail({
      tz: 'Europe/Rome', fmtDate: fmt,
      calendar: { title: 'Work', color: '#4285F4', accountName: 'me@gmail.com' },
      attendees: [{ name: 'Me', email: 'me@gmail.com', status: 'accepted' }, { name: 'Sara', email: 's@x.com', status: 'pending' }],
      event: {
        id: '1', calendarId: 'c', title: 'Review', allDay: false, availability: 'busy', timeZone: 'America/New_York',
        location: 'https://meet.google.com/abc-defg-hij', notes: 'Bring numbers', alarms: [{ relativeOffset: -10 }, { relativeOffset: -10 }],
        recurrenceRule: { frequency: 'weekly' },
      },
    });
    expect(d).toMatchObject({
      source: 'Work · me@gmail.com', color: '#4285F4', notes: 'Bring numbers', location: null,
      call: { service: 'Google Meet' }, repeats: 'Every week', reminders: ['10 min before'],
      peopleSummary: '2 guests · 1 going', free: false, timeZone: 'America/New_York',
    });
  });

  it('opens only web, mail and phone links', () => {
    expect(openable('https://a.com')).toBe(true);
    expect(openable('mailto:a@b.c')).toBe(true);
    expect(openable('javascript:alert(1)')).toBe(false);
    expect(openable('intent://x')).toBe(false);
  });
});
