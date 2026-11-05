/**
 * The full story of one calendar event, for its read-only sheet: description, call link, place, people, how it repeats
 * and its reminders. Read from the phone's calendar when the sheet opens (Google, Outlook, Samsung or any account
 * synced to it) and never stored. Pure, so the parsing is testable; `device-calendar.ts` does the reading.
 */

/** The fields of expo-calendar's event and attendee that the sheet uses. */
export interface RawEvent {
  id: string;
  calendarId: string;
  title: string;
  notes?: string | null;
  location?: string | null;
  url?: string | null;
  timeZone?: string | null;
  allDay: boolean;
  availability?: string;
  status?: string;
  organizerEmail?: string | null;
  organizer?: { name?: string; email?: string } | null;
  recurrenceRule?: { frequency?: string; interval?: number; occurrence?: number; endDate?: string | Date } | null;
  alarms?: { relativeOffset?: number }[] | null;
}
export interface RawAttendee { name?: string; email?: string; role?: string; status?: string; isCurrentUser?: boolean }
export interface RawCalendar { title: string; color?: string; accountName?: string }

export type Rsvp = 'going' | 'maybe' | 'declined' | 'waiting';
export interface Person { name: string; email?: string; organizer: boolean; you: boolean; rsvp: Rsvp }
export interface CallLink { service: string; url: string }

export interface EventDetail {
  /** "Work · you@gmail.com". */
  source: string;
  color?: string;
  /** The description as plain paragraphs, links left in place as text. */
  notes: string;
  links: string[];
  call: CallLink | null;
  location: string | null;
  repeats: string | null;
  reminders: string[];
  people: Person[];
  /** "6 guests · 4 going". */
  peopleSummary: string | null;
  /** The event says it is free time, so it does not block the plan. */
  free: boolean;
  /** Set when the event's own zone differs from the person's. */
  timeZone: string | null;
}

/** The calendar event behind a `FixedEvent` id ("cal:<event id>:<occurrence start>"); null for events made in Parabolic. */
export function deviceRef(fixedId: string): { id: string; start: number } | null {
  const m = /^cal:(.+):(-?\d+)$/.exec(fixedId);
  return m ? { id: m[1]!, start: Number(m[2]) } : null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/**
 * Google and Outlook keep descriptions as HTML. Line breaks, paragraphs and list items become new lines, the tags go,
 * entities are decoded, and a link keeps its address so it can still be found and opened.
 */
export function plainNotes(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gis, (_, href: string, text: string) => {
      const t = text.replace(/<[^>]+>/g, '').trim();
      return !t || t === href || href.startsWith('mailto:') ? (href.startsWith('mailto:') ? t || href.slice(7) : href) : `${t} (${href})`;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
      const k = e.toLowerCase();
      if (k.startsWith('#x')) return String.fromCodePoint(parseInt(k.slice(2), 16));
      if (k.startsWith('#')) return k === '#39' ? "'" : String.fromCodePoint(Number(k.slice(1)));
      return ENTITIES[k] ?? all;
    })
    .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const URL_RE = /\bhttps?:\/\/[^\s<>()"']+[^\s<>()"'.,;:!?]/gi;

/** Every web address in the text, once each, in order. */
export function findLinks(...texts: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const t of texts) for (const m of (t ?? '').match(URL_RE) ?? []) if (!out.includes(m)) out.push(m);
  return out;
}

const CALLS: [RegExp, string][] = [
  [/^https?:\/\/meet\.google\.com\//i, 'Google Meet'],
  [/^https?:\/\/([\w-]+\.)?zoom\.us\/(j|my|w)\//i, 'Zoom'],
  [/^https?:\/\/teams\.(microsoft|live)\.com\//i, 'Microsoft Teams'],
  [/^https?:\/\/([\w-]+\.)?webex\.com\//i, 'Webex'],
  [/^https?:\/\/whereby\.com\//i, 'Whereby'],
  [/^https?:\/\/([\w-]+\.)?gotomeeting\.com\//i, 'GoTo Meeting'],
  [/^https?:\/\/meet\.jit\.si\//i, 'Jitsi'],
];

/** The first link that joins a video call, and the service it belongs to. */
export function callLink(links: string[]): CallLink | null {
  for (const url of links) for (const [re, service] of CALLS) if (re.test(url)) return { service, url };
  return null;
}

const WEEKLY: Record<string, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };

/** "Every week", "Every 2 weeks, 10 times", "Every month until 1 Mar 2027". */
export function repeatText(rule: RawEvent['recurrenceRule'], fmtDate: (d: Date) => string): string | null {
  const unit = rule?.frequency ? WEEKLY[rule.frequency.toLowerCase()] : undefined;
  if (!rule || !unit) return null;
  const n = rule.interval && rule.interval > 1 ? rule.interval : 1;
  let s = n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
  if (rule.occurrence && rule.occurrence > 0) s += `, ${rule.occurrence} times`;
  else if (rule.endDate) {
    const d = new Date(rule.endDate);
    if (Number.isFinite(d.getTime())) s += ` until ${fmtDate(d)}`;
  }
  return s;
}

/** "10 min before", "1 day before", "At the start". A positive offset (after the start) is shown as such. */
export function reminderText(offsetMin: number): string {
  const m = Math.abs(Math.round(offsetMin));
  if (m === 0) return 'At the start';
  const unit = m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? '' : 's'}` : m % 60 === 0 ? `${m / 60} h` : `${m} min`;
  return `${unit} ${offsetMin < 0 ? 'before' : 'after'}`;
}

const RSVP: Record<string, Rsvp> = { accepted: 'going', tentative: 'maybe', declined: 'declined' };

/** The organiser first, then you, then everyone else by how they answered and by name. */
export function peopleOf(attendees: RawAttendee[], organizerEmail?: string | null): Person[] {
  const order: Record<Rsvp, number> = { going: 0, maybe: 1, waiting: 2, declined: 3 };
  const org = organizerEmail?.toLowerCase();
  return attendees
    .filter(a => a.name || a.email)
    .map(a => {
      const email = a.email || undefined;
      const organizer = a.role?.toLowerCase() === 'organizer' || (!!org && email?.toLowerCase() === org);
      return { name: a.name?.trim() || email!, ...(email ? { email } : {}), organizer, you: !!a.isCurrentUser, rsvp: RSVP[a.status?.toLowerCase() ?? ''] ?? 'waiting' };
    })
    .sort((a, b) => Number(b.organizer) - Number(a.organizer) || Number(b.you) - Number(a.you)
      || order[a.rsvp] - order[b.rsvp] || a.name.localeCompare(b.name));
}

export function toEventDetail({ event, attendees, calendar, tz, fmtDate }: {
  event: RawEvent; attendees: RawAttendee[]; calendar: RawCalendar | null; tz: string; fmtDate(d: Date): string;
}): EventDetail {
  const notes = plainNotes(event.notes);
  const links = findLinks(event.url, event.location, notes);
  const people = peopleOf(attendees, event.organizerEmail ?? event.organizer?.email);
  const going = people.filter(p => p.rsvp === 'going').length;
  const location = event.location?.trim() || null;
  return {
    source: [calendar?.title, calendar?.accountName && calendar.accountName !== calendar.title ? calendar.accountName : null].filter(Boolean).join(' · ') || 'Calendar',
    ...(calendar?.color ? { color: calendar.color } : {}),
    notes, links, call: callLink(links),
    // A location that is only the call link is shown as the Join button, not as a place.
    location: location && !/^https?:\/\/\S+$/i.test(location) ? location : null,
    repeats: repeatText(event.recurrenceRule, fmtDate),
    reminders: [...new Set((event.alarms ?? []).map(a => a.relativeOffset).filter((o): o is number => typeof o === 'number').sort((a, b) => a - b))].map(reminderText),
    people,
    peopleSummary: people.length > 1 ? `${people.length} guests · ${going} going` : null,
    free: !event.allDay && event.availability?.toLowerCase() === 'free',
    timeZone: event.timeZone && event.timeZone !== tz && !event.allDay ? event.timeZone : null,
  };
}

/** Only web, mail and phone links are opened from a description; anything else stays as text. */
export const openable = (url: string) => /^(https?:|mailto:|tel:)/i.test(url);
