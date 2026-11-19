import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { MONTH_NAMES, WEEKDAY_SHORT, addDays, formatHM, toWall, type Instant } from '@parabolic/shared';
import { Sheet } from '@/components/sheet';
import { FlowText } from '@/components/flow-number';
import { Press } from '@/components/press';
import { Icon, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useStore } from '@/state/store';
import { openInCalendarApp, readEventDetail } from '@/calendar/device-calendar';
import { deviceRef, openable, type EventDetail, type Person } from '@/calendar/details';

const RSVP_LABEL: Record<Person['rsvp'], string> = { going: 'Going', maybe: 'Maybe', declined: 'Declined', waiting: 'No reply' };
const RSVP_COLOR: Record<Person['rsvp'], string> = {
  going: paper.color.textPrimary, maybe: paper.color.textSecondary, declined: paper.color.textTertiary, waiting: paper.color.textTertiary,
};

/**
 * A calendar event, read-only (Parabolic never changes the calendar): its description, call link, place, people, how it
 * repeats and its reminders, read live from the phone's calendar, so events made in Google Calendar, Outlook or any
 * synced account show everything they hold. "Open in Calendar" hands over to the app where it can be changed.
 */
export default function CalendarEventSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useStore(s => s.events.find(e => e.id === id));
  const tz = useStore(s => s.settings.timeZone);
  const [detail, setDetail] = useState<EventDetail | null | 'loading'>('loading');
  const fromDevice = !!id && deviceRef(id) != null;

  useEffect(() => {
    let live = true;
    // An id that is not a phone calendar event resolves to null, which shows what the event itself holds.
    readEventDetail(id ?? '', tz, d => `${d.getDate()} ${MONTH_NAMES[d.getMonth()]!.slice(0, 3)} ${d.getFullYear()}`)
      .then(d => { if (live) setDetail(d); })
      .catch(() => { if (live) setDetail(null); });
    return () => { live = false; };
  }, [id, tz]);

  if (!event) {
    return <Sheet tone="cobalt"><T v="heading">This event is no longer in your calendar.</T></Sheet>;
  }

  const open = (url: string) => { if (!openable(url)) return; haptic.tap(); Linking.openURL(url).catch(() => useStore.getState().showToast('Could not open that link.')); };
  const d = detail === 'loading' ? null : detail;
  const where = d?.location ?? event.detail ?? null;

  return (
    <Sheet tone="cobalt" contentStyle={styles.body}
      footer={fromDevice ? {
        label: 'Open in Calendar',
        onPress: () => { haptic.tap(); openInCalendarApp(event.id).catch(() => useStore.getState().showToast('Could not open your calendar app.')); },
      } : undefined}
      footerNote={fromDevice ? 'Read-only here. Change it in your calendar and it updates in Parabolic.' : undefined}>
      <View style={styles.source}>
        <View style={[styles.swatch, { backgroundColor: d?.color ?? paper.color.accentCobalt }]} />
        <T v="caption" c={paper.color.textSecondary} numberOfLines={1} style={styles.grow}>{d?.source ?? 'Your calendar'}</T>
      </View>
      <T v="display" accessibilityRole="header">{event.title}</T>

      <View style={styles.when} accessible accessibilityLabel={whenText(event.start, event.end, !!event.allDay, tz)}>
        <Icon n="clock" s={18} c={paper.color.icon} />
        <View style={styles.grow}>
          <FlowText value={whenText(event.start, event.end, !!event.allDay, tz)} style={{ color: paper.color.textPrimary, fontSize: 15, lineHeight: 21 }} />
          {d?.repeats && <T v="caption" c={paper.color.textSecondary}>{d.repeats}</T>}
          {d?.timeZone && <T v="caption" c={paper.color.textSecondary}>Set in {d.timeZone.replace(/_/g, ' ')}</T>}
        </View>
      </View>

      {d?.call && (
        <Press accessibilityRole="link" accessibilityLabel={`Join with ${d.call.service}`} onPress={() => open(d.call!.url)} style={styles.join}>
          <Icon n="play" s={16} c={paper.color.bg} />
          <Text style={styles.joinText}>Join with {d.call.service}</Text>
        </Press>
      )}

      {where && (
        <Press accessibilityRole="link" accessibilityLabel={`${where}. Open in maps.`} onPress={() => open(mapsUrl(where))} style={styles.row}>
          <Icon n="pin" s={18} c={paper.color.icon} />
          <T v="body" style={styles.grow}>{where}</T>
          <Icon n="right" s={14} c={paper.color.textTertiary} />
        </Press>
      )}

      {detail === 'loading' && fromDevice && <ActivityIndicator color={paper.color.textSecondary} style={styles.loading} />}

      {d?.notes ? (
        <View style={styles.section}>
          <T v="eyebrow" c={paper.color.textTertiary}>Description</T>
          <T v="body" selectable c={paper.color.textPrimary}>{d.notes}</T>
        </View>
      ) : d && <T v="callout" c={paper.color.textTertiary}>No description.</T>}

      {d && d.links.filter(l => l !== d.call?.url).length > 0 && (
        <View style={styles.section}>
          <T v="eyebrow" c={paper.color.textTertiary}>Links</T>
          {d.links.filter(l => l !== d.call?.url).map(l => (
            <Press key={l} accessibilityRole="link" accessibilityLabel={`Open ${l}`} onPress={() => open(l)} style={styles.row}>
              <Icon n="send" s={16} c={paper.color.accentCobalt} />
              <T v="callout" c={paper.color.accentCobalt} numberOfLines={1} style={styles.grow}>{l.replace(/^https?:\/\//, '')}</T>
            </Press>
          ))}
        </View>
      )}

      {d && d.people.length > 0 && (
        <View style={styles.section}>
          <View style={styles.between}>
            <T v="eyebrow" c={paper.color.textTertiary}>People</T>
            {d.peopleSummary && <T v="caption" c={paper.color.textSecondary}>{d.peopleSummary}</T>}
          </View>
          {d.people.map(p => (
            <Press key={`${p.email ?? p.name}`} accessibilityRole={p.email ? 'link' : 'text'} disabled={!p.email}
              accessibilityLabel={`${p.name}${p.organizer ? ', organiser' : ''}${p.you ? ', you' : ''}. ${RSVP_LABEL[p.rsvp]}.${p.email ? ' Write an email.' : ''}`}
              onPress={() => p.email && open(`mailto:${p.email}`)} style={styles.person}>
              <View style={styles.avatar}><Text style={styles.avatarText}>{p.name.slice(0, 1).toUpperCase()}</Text></View>
              <View style={styles.grow}>
                <T v="body" numberOfLines={1}>{p.name}{p.you ? ' (you)' : ''}</T>
                {(p.organizer || (p.email && p.email !== p.name)) && (
                  <T v="caption" c={paper.color.textSecondary} numberOfLines={1}>{[p.organizer ? 'Organiser' : null, p.email !== p.name ? p.email : null].filter(Boolean).join(' · ')}</T>
                )}
              </View>
              <T v="caption" c={RSVP_COLOR[p.rsvp]}>{RSVP_LABEL[p.rsvp]}</T>
            </Press>
          ))}
        </View>
      )}

      {d && d.reminders.length > 0 && (
        <View style={styles.when}>
          <Icon n="flag" s={18} c={paper.color.icon} />
          <T v="body" style={styles.grow}>Reminders: {d.reminders.join(', ')}</T>
        </View>
      )}

      {/* What the planner does with it: every recommendation is explained, so is this. */}
      <View style={styles.planner}>
        <Icon n="lock" s={16} />
        <T v="callout" c={paper.color.textSecondary} style={styles.grow}>
          {event.allDay ? 'Busy all day: nothing is planned on these days.'
            : d?.free ? 'Marked as free in your calendar, but Parabolic still keeps this time clear.'
            : 'Protected time. Parabolic plans your tasks around it and never moves it.'}
        </T>
      </View>

      {fromDevice && detail === null && (
        <T v="callout" c={paper.color.textTertiary}>
          {Platform.OS === 'web' ? 'Details are read from the phone’s calendar.' : 'Could not read more about this event. Check calendar access in Settings.'}
        </T>
      )}
    </Sheet>
  );
}

/** "Thu 5 Nov · 14:00–15:00", "Mon 16 – Wed 18 Nov · all day". */
function whenText(start: Instant, end: Instant, allDay: boolean, tz: string): string {
  const day = (t: Instant) => { const w = toWall(t, tz); return `${WEEKDAY_SHORT[w.weekday]} ${w.day} ${MONTH_NAMES[w.month - 1]!.slice(0, 3)}`; };
  if (allDay) {
    const last = addDays(end, -1, tz);
    return last > start ? `${day(start)} – ${day(last)} · all day` : `${day(start)} · all day`;
  }
  const sameDay = toWall(start, tz).day === toWall(end, tz).day && end - start < 86_400_000;
  return sameDay ? `${day(start)} · ${formatHM(start, tz)}–${formatHM(end, tz)}` : `${day(start)} ${formatHM(start, tz)} – ${day(end)} ${formatHM(end, tz)}`;
}

const mapsUrl = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

const styles = StyleSheet.create({
  body: { gap: 18 },
  grow: { flex: 1 },
  source: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  when: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  join: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 52, borderRadius: 999, backgroundColor: paper.color.accentCobalt },
  joinText: { color: paper.color.bg, fontSize: 17, fontWeight: '700' },
  loading: { alignSelf: 'flex-start' },
  section: { gap: 8 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  avatar: { width: 32, height: 32, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700' },
  planner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14, borderRadius: 16, backgroundColor: paper.color.surfaceChip },
});
