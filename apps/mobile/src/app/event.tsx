import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { formatDuration, formatHM, MINUTE, minuteOfDay, startOfDay } from '@parabolic/shared';
import { DateStrip, TimeColumns, dateText } from '@/components/event/pickers';
import { DayStrip } from '@/components/event/day-strip';
import { Press } from '@/components/press';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { atTimeOfDay, draftConflicts, draftOf, eventFromDraft, freeBefore, moveStart, newDraft, onDay, stripBlocks, withEnd, type EventDraft } from '@/state/event-editor';
import { useStore } from '@/state/store';

type Open = 'start-date' | 'start-time' | 'end-date' | 'end-time' | null;

/**
 * The event editor: title, when it starts and ends, notes, and the day around it. Events made here are fixed:
 * Parabolic plans around them and never moves them. Calendar events are read-only and open a note instead.
 */
export default function EventEditor() {
  const { at, id } = useLocalSearchParams<{ at?: string; id?: string }>();
  const { events, tasks, now, settings, addEvent, updateEvent, removeEvent, toast } = useStore(useShallow(s => ({
    events: s.events, tasks: s.tasks, now: s.now, settings: s.settings, addEvent: s.addEvent, updateEvent: s.updateEvent, removeEvent: s.removeEvent, toast: s.showToast,
  })));
  const tz = settings.timeZone;
  const existing = id ? events.find(e => e.id === id) : undefined;
  const { width } = useWindowDimensions();
  const [draft, setDraft] = useState<EventDraft>(() => (existing ? draftOf(existing) : newDraft({ at: at != null && Number.isFinite(Number(at)) ? Number(at) : undefined, now })));
  const [open, setOpen] = useState<Open>(null);
  const [error, setError] = useState('');
  const toggle = (o: Exclude<Open, null>) => { haptic.tick(); setOpen(open === o ? null : o); };

  const conflicts = useMemo(() => draftConflicts(draft, events, tasks, existing?.id), [draft, events, tasks, existing?.id]);
  const blocks = useMemo(() => stripBlocks({ day: draft.start, tz, draft, events, tasks, ignoreId: existing?.id }), [draft, tz, events, tasks, existing?.id]);
  const free = useMemo(() => freeBefore({ draft, blocks, settings, now }), [draft, blocks, settings, now]);

  if (id && !existing) return <Note text="This event no longer exists." />;
  if (existing && existing.source !== 'parabolic') return <Note text={`“${existing.title}” comes from your calendar. Change it there; Parabolic only reads it.`} />;

  const set = (d: EventDraft) => { setError(''); setDraft(d); };
  const save = () => {
    if (conflicts.tasks.length) {
      setError(`That overlaps your plan for “${conflicts.tasks[0]}”. Move that task first, or pick another time.`);
      haptic.warn();
      return;
    }
    const e = eventFromDraft(draft, existing?.id ?? `e${now}${Math.round(draft.title.length * 7919)}`);
    const when = `${formatHM(e.start, tz)} to ${formatHM(e.end, tz)}`;
    haptic.success();
    if (existing) { updateEvent(e); toast(`Updated “${e.title}”, ${when}.`, () => updateEvent(existing)); }
    else { addEvent(e); toast(`Added “${e.title}”, ${when}.`, () => removeEvent(e.id)); }
    router.back();
  };
  const remove = () => {
    if (!existing) return;
    haptic.firm();
    removeEvent(existing.id);
    toast(`Deleted “${existing.title}”.`, () => addEvent(existing));
    router.back();
  };

  const startDay = startOfDay(draft.start, tz);
  const free_ = free >= 60 ? `${Math.floor(free / 60)} h ${String(free % 60).padStart(2, '0')}` : `${free} min`;
  const summary = conflicts.tasks.length ? `Overlaps your plan for “${conflicts.tasks[0]}”.`
    : conflicts.events.length ? `Overlaps ${conflicts.events.join(', ')}. Both stay where they are.`
    : free > 0 ? `No conflicts. ${free_} of free time stays before it.` : 'No conflicts. It follows straight on from the item before.';

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Press to={0.94} accessibilityRole="button" accessibilityLabel="Cancel" onPress={() => { haptic.tick(); router.back(); }} style={styles.topBtn}><Text style={styles.cancel}>Cancel</Text></Press>
        <Text style={styles.heading} accessibilityRole="header">{existing ? 'Edit event' : 'New event'}</Text>
        <Press to={0.94} accessibilityRole="button" accessibilityLabel={existing ? 'Save event' : 'Add event'} onPress={save} style={styles.primary}><Text style={styles.primaryText}>{existing ? 'Save' : 'Add'}</Text></Press>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <TextInput value={draft.title} onChangeText={t => set({ ...draft, title: t })} autoFocus={!existing} placeholder="Title" placeholderTextColor={paper.color.textTertiary}
            style={styles.title} accessibilityLabel="Title" returnKeyType="done" />
          <View style={styles.rule} />
          <TextInput value={draft.notes} onChangeText={t => set({ ...draft, notes: t })} placeholder="Notes" placeholderTextColor={paper.color.textTertiary}
            style={styles.notes} accessibilityLabel="Notes" multiline />
        </View>

        <View style={styles.card}>
          <When label="Starts" date={dateText(draft.start, tz)} time={formatHM(draft.start, tz)} open={open} dateKey="start-date" timeKey="start-time" toggle={toggle} />
          {open === 'start-date' && <DateStrip value={draft.start} today={now} tz={tz} onPick={d => set(moveStart(draft, onDay(draft.start, d, tz)))} />}
          {open === 'start-time' && <TimeColumns minutes={minuteOfDay(draft.start, tz)} onPick={m => set(moveStart(draft, atTimeOfDay(draft.start, m, tz)))} />}
          <View style={styles.rule} />
          <When label="Ends" date={dateText(draft.end, tz)} time={formatHM(draft.end, tz)} open={open} dateKey="end-date" timeKey="end-time" toggle={toggle} />
          {open === 'end-date' && <DateStrip value={draft.end} today={now} tz={tz} onPick={d => set(withEnd(draft, onDay(draft.end, d, tz)))} />}
          {open === 'end-time' && <TimeColumns minutes={minuteOfDay(draft.end, tz)} onPick={m => set(withEnd(draft, atTimeOfDay(draft.end, m, tz)))} />}
          <View style={styles.rule} />
          <View style={styles.row}>
            <Text style={styles.label}>Length</Text>
            <Text style={styles.value}>{formatDuration(Math.round((draft.end - draft.start) / MINUTE))}</Text>
          </View>
          <View style={styles.rule} />
          <View style={styles.row}>
            <Text style={styles.label}>Time zone</Text>
            <Text style={styles.value}>{tz.split('/').pop()?.replace(/_/g, ' ')}</Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Fixed in your plan</Text>
          <Text style={styles.sub}>Parabolic works around it and never moves it.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Your {dateText(draft.start, tz).split(' ')[0]}</Text>
          <DayStrip day={startDay} blocks={blocks} settings={settings} width={width - paper.space.lg * 2 - 28} />
          <Text style={[styles.summary, (conflicts.tasks.length > 0) && { color: paper.color.danger }, (conflicts.events.length > 0 && !conflicts.tasks.length) && { color: paper.color.accentYellow }]}>{summary}</Text>
        </View>

        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        {existing && (
          <Press to={0.97} accessibilityRole="button" accessibilityLabel={`Delete ${existing.title}`} onPress={remove} style={styles.delete}>
            <Text style={styles.deleteText}>Delete event</Text>
          </Press>
        )}
      </ScrollView>
    </View>
  );
}

function When({ label, date, time, open, dateKey, timeKey, toggle }: { label: string; date: string; time: string; open: Open; dateKey: Exclude<Open, null>; timeKey: Exclude<Open, null>; toggle(o: Exclude<Open, null>): void }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Press to={0.95} accessibilityRole="button" accessibilityLabel={`${label} date ${date}`} accessibilityState={{ expanded: open === dateKey }} onPress={() => toggle(dateKey)} style={[styles.pill, open === dateKey && styles.pillOn]}>
          <Text style={[styles.pillText, open === dateKey && { color: paper.color.accentCyan }]}>{date}</Text>
        </Press>
        <Press to={0.95} accessibilityRole="button" accessibilityLabel={`${label} time ${time}`} accessibilityState={{ expanded: open === timeKey }} onPress={() => toggle(timeKey)} style={[styles.pill, open === timeKey && styles.pillOn]}>
          <Text style={[styles.pillText, open === timeKey && { color: paper.color.accentCyan }]}>{time}</Text>
        </Press>
      </View>
    </View>
  );
}

function Note({ text }: { text: string }) {
  return (
    <View style={[styles.screen, { padding: 24, gap: 16 }]}>
      <Text style={styles.heading}>Event</Text>
      <Text style={styles.sub}>{text}</Text>
      <Press to={0.97} accessibilityRole="button" accessibilityLabel="Done" onPress={() => router.back()} style={styles.primary}><Text style={styles.primaryText}>Done</Text></Press>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.sheet },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: paper.space.lg, paddingTop: 24, paddingBottom: 8 },
  topBtn: { minHeight: 44, minWidth: 60, justifyContent: 'center' },
  cancel: { color: paper.color.textSecondary, fontSize: 17 },
  heading: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700' },
  primary: { height: 40, minWidth: 70, paddingHorizontal: 18, borderRadius: 999, backgroundColor: paper.color.fabFill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: paper.color.bg, fontSize: 15, fontWeight: '700' },
  body: { paddingHorizontal: paper.space.lg, paddingBottom: 40, gap: 12 },
  card: { backgroundColor: paper.color.menu, borderRadius: paper.radius.md, paddingHorizontal: 14, paddingVertical: 4 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: paper.color.surfaceChip },
  title: { color: paper.color.textPrimary, fontSize: 22, fontWeight: '800', minHeight: 56 },
  notes: { color: paper.color.textPrimary, fontSize: 17, minHeight: 56, paddingTop: 14, paddingBottom: 12 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { color: paper.color.textPrimary, fontSize: 17, paddingVertical: 12 },
  value: { color: paper.color.textSecondary, fontSize: 17 },
  sub: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 19, paddingBottom: 12, marginTop: -6 },
  pill: { minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: paper.color.surfaceChip, justifyContent: 'center' },
  pillOn: { backgroundColor: paper.color.intelFill },
  pillText: { color: paper.color.textPrimary, fontSize: 15, fontVariant: ['tabular-nums'] },
  cardTitle: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700', paddingTop: 12, paddingBottom: 8 },
  summary: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18, paddingTop: 6, paddingBottom: 12 },
  error: { color: paper.color.danger, fontSize: 15, lineHeight: 19, paddingHorizontal: 4 },
  delete: { minHeight: 48, borderRadius: paper.radius.md, backgroundColor: paper.color.menu, alignItems: 'center', justifyContent: 'center' },
  deleteText: { color: paper.color.danger, fontSize: 17, fontWeight: '700' },
});
