import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Svg, { Circle } from 'react-native-svg';
import { WEEKDAY_LETTERS_MON, addDays, mondayColumn, startOfDay, toWall, type Instant } from '@parabolic/shared';
import { day } from '@/design/day-tokens';
import { haptic } from '@/design/motion';
import { MenuGlyph } from './day-glyphs';

const L = day.layout;
const C = day.color;

/**
 * Floating pill: profile menu on the left, the selected day's week, readiness on the right.
 * Content scrolls underneath it.
 */
export function DayHeader({ top, selected, today, timeZone, readiness, onSelect, onReadiness, onProfile }: {
  top: number; selected: Instant; today: Instant; timeZone: string; readiness: number;
  onSelect(d: Instant): void; onReadiness(): void; onProfile(): void;
}) {
  const monday = addDays(selected, -mondayColumn(selected, timeZone), timeZone);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i, timeZone));
  const sel0 = startOfDay(selected, timeZone);
  const today0 = startOfDay(today, timeZone);
  return (
    <View style={[styles.pill, { top: top + L.pillTop }]}>
      <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: C.pill }]} />
      <Pressable accessibilityRole="button" accessibilityLabel="You" onPress={() => { haptic.tap(); onProfile(); }} hitSlop={4}
        style={({ pressed }) => [styles.menu, pressed && { opacity: 0.7 }]}>
        <MenuGlyph />
      </Pressable>
      <View style={styles.week}>
        {days.map((d, i) => {
          const on = d === sel0;
          const w = toWall(d, timeZone);
          return (
            <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: on }}
              accessibilityLabel={`${w.day}${d === today0 ? ', today' : ''}`} onPress={() => { haptic.tick(); onSelect(d); }} style={styles.dayHit}>
              <View style={[styles.day, on && { backgroundColor: C.daySelected }]}>
                {d === today0 && <View style={styles.todayDot} />}
                <Text style={[styles.letter, on && { color: '#FFFFFF', fontWeight: '700' }]}>{WEEKDAY_LETTERS_MON[i]}</Text>
                <Text style={[styles.number, on && { color: '#FFFFFF' }]}>{w.day}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <ReadinessRing value={readiness} onPress={() => { haptic.tap(); onReadiness(); }} />
    </View>
  );
}

function ReadinessRing({ value, onPress }: { value: number; onPress(): void }) {
  const s = L.ring;
  const sw = 4;
  const r = (s - sw) / 2;
  const c = 2 * Math.PI * r;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Readiness ${value} of 100. Open insights.`} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [{ width: s, height: s, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.75 }]}>
      <Svg width={s} height={s} style={StyleSheet.absoluteFill}>
        <Circle cx={s / 2} cy={s / 2} r={r} stroke={C.ringTrack} strokeWidth={sw} fill="none" />
        <Circle cx={s / 2} cy={s / 2} r={r} stroke={C.ringOn} strokeWidth={sw} fill="none" strokeLinecap="round"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - Math.max(0, Math.min(100, value)) / 100)} transform={`rotate(-90 ${s / 2} ${s / 2})`} />
      </Svg>
      <Text style={styles.ringText}>{Math.round(value)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    position: 'absolute', left: L.pillInset, right: L.pillInset, height: L.pillHeight, borderRadius: L.pillHeight / 2, overflow: 'hidden',
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, gap: 4,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.06)',
  },
  menu: { width: L.menuButton, height: L.menuButton, borderRadius: L.menuButton / 2, backgroundColor: C.menuButton, alignItems: 'center', justifyContent: 'center' },
  week: { flex: 1, flexDirection: 'row' },
  dayHit: { flex: 1, alignItems: 'center', justifyContent: 'center', height: L.pillHeight },
  day: { width: L.daySelectedW, height: L.daySelectedH, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 1 },
  todayDot: { position: 'absolute', top: 3, left: 6, width: 7, height: 7, borderRadius: 4, backgroundColor: C.todayDot },
  letter: { color: C.dayLetter, fontSize: 12.5, fontWeight: '600' },
  number: { color: C.dayNumber, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'], opacity: 0.86 },
  ringText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
