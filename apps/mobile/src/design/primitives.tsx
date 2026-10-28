import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { useAnimatedProps, withSpring } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { HIT, color, radius, space } from './tokens';
import { paper } from './paper-tokens';
import { haptic, spring } from './motion';
import { Press } from '@/components/press';

/* ---------- Text ---------- */

type Variant = 'display' | 'title' | 'heading' | 'body' | 'callout' | 'caption' | 'eyebrow' | 'mono' | 'numeral';
const variants: Record<Variant, TextStyle> = {
  display: { fontSize: 32, fontWeight: '700', letterSpacing: -0.96, lineHeight: 38 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.52, lineHeight: 32 },
  heading: { fontSize: 17, fontWeight: '700', letterSpacing: -0.34, lineHeight: 22 },
  body: { fontSize: 15, lineHeight: 21 },
  callout: { fontSize: 13.5, lineHeight: 19 },
  caption: { fontSize: 12, lineHeight: 16 },
  eyebrow: { fontSize: 11.5, letterSpacing: 1.2, textTransform: 'uppercase', fontWeight: '700' },
  mono: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  numeral: { fontSize: 48, fontWeight: '700', letterSpacing: -1.9, fontVariant: ['tabular-nums'] },
};

export function T({ v = 'body', c = color.text, style, ...rest }: TextProps & { v?: Variant; c?: string }) {
  return <Text {...rest} style={[variants[v], { color: c }, style]} />;
}

/* ---------- Icons (one stroke set, cross-platform) ---------- */

const PATHS: Record<string, string> = {
  check: 'M5 12.5l4.2 4.2L19 7',
  clock: 'M12 7.5V12l3 2 M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z',
  x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  play: 'M8 5.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4l-10-6.2A.8.8 0 0 0 8 5.8z',
  pause: 'M8.5 6v12M15.5 6v12',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  pulse: 'M3 12h4l2-5 4 10 2-5h6',
  sliders: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM8 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z',
  steps: 'M10 7h10M10 12h10M10 17h10M4 6.5l1.2 1.2L7.5 5.5M4 11.5l1.2 1.2 2.3-2.2M4.5 17h2',
  right: 'M9.5 6l6 6-6 6',
  left: 'M14.5 6l-6 6 6 6',
  up: 'M6 14.5l6-6 6 6',
  down: 'M6 9.5l6 6 6-6',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20',
  target: 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0zM16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0z',
  calendar: 'M4 10h16M8.5 3.5v4M15.5 3.5v4M6.5 5.5h11A2.5 2.5 0 0 1 20 8v9.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5V8a2.5 2.5 0 0 1 2.5-2.5z',
  flag: 'M6 21V4.5M6 5h10.5l-2 3.8 2 3.7H6',
  lock: 'M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M7.5 10.5h9a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-5.5a2 2 0 0 1 2-2z',
  layers: 'M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4',
  undo: 'M9 7.5L4.5 12 9 16.5M5 12h9.5a5 5 0 0 1 0 10H12',
  fast: 'M4.5 7v10l7-5zM12.5 7v10l7-5z',
  send: 'M5 12h13M13 6.5l5.5 5.5-5.5 5.5',
  chat: 'M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.5V15h-.5A2.5 2.5 0 0 1 4 12.5z',
  tasks: 'M10 7h10M10 12h10M10 17h10M4 7.5l1.3 1.3L8 6M4 12.5l1.3 1.3L8 11M4 17.5l1.3 1.3L8 16',
  make: 'M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19zM14 7l3 3',
  mic: 'M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3',
  waves: 'M5 10v4M8.5 7v10M12 4.5v15M15.5 8v8M19 10.5v3',
  more2: 'M6 12h.01M12 12h.01M18 12h.01',
  umbrella: 'M3 12a9 9 0 0 1 18 0H3zM12 12v6.2a2 2 0 0 0 4 0',
  pin: 'M12 21s6-5.2 6-10a6 6 0 0 0-12 0c0 4.8 6 10 6 10zM12 8.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z',
  info: 'M12 11v5.5M12 7.8v.2M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z',
};

export function Icon({ n, s = 20, c = color.text, w = 1.6 }: { n: keyof typeof PATHS | string; s?: number; c?: string; w?: number }) {
  const filled = n === 'play';
  return (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d={PATHS[n] ?? ''} stroke={c} strokeWidth={n === 'more' ? 2.6 : w} strokeLinecap="round" strokeLinejoin="round" fill={filled ? c : 'none'} />
    </Svg>
  );
}

/* ---------- Buttons ---------- */

type BtnKind = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({
  label, icon, kind = 'primary', onPress, style, compact, accessibilityLabel, disabled,
}: { label: string; icon?: string; kind?: BtnKind; onPress: () => void; style?: StyleProp<ViewStyle>; compact?: boolean; accessibilityLabel?: string; disabled?: boolean }) {
  const primary = kind === 'primary';
  const fg = primary ? color.emberInk : kind === 'danger' ? color.danger : color.text;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={() => {
        if (primary) haptic.firm();
        else haptic.tap();
        onPress();
      }}
      style={[
        styles.btn,
        compact && styles.btnCompact,
        primary && styles.btnPrimary,
        kind === 'secondary' && styles.btnSecondary,
        kind === 'danger' && styles.btnDanger,
        disabled && { opacity: 0.5 },
        style,
      ]}>
      {icon && <Icon n={icon} s={15} c={fg} w={2} />}
      <Text style={[styles.btnLabel, primary && styles.btnLabelPrimary, { color: fg }, compact && { fontSize: 13 }]}>{label}</Text>
    </Press>
  );
}

export function IconButton({ icon, label, onPress, size = 18, tint = color.textSecondary }: { icon: string; label: string; onPress: () => void; size?: number; tint?: string }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={() => { haptic.tap(); onPress(); }} style={styles.iconBtn}>
      <Icon n={icon} s={size} c={tint} />
    </Press>
  );
}

/* ---------- Segmented control ---------- */

export function Segmented<V extends string>({ value, options, onChange, label, small }: {
  value: V; options: { value: V; label: string }[]; onChange: (v: V) => void; label: string; small?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.seg}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { haptic.tick(); onChange(o.value); }}
            style={[styles.segItem, small && { height: 30 }, on && styles.segOn]}>
            <Text numberOfLines={1} style={[styles.segLabel, small && { fontSize: 12 }, { color: on ? color.bg : color.textSecondary, fontWeight: on ? '700' : '600' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, on, onPress, dot }: { label: string; on: boolean; onPress: () => void; dot?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { haptic.tick(); onPress(); }}
      style={[styles.chip, on && styles.chipOn]}>
      {dot && <View style={[styles.dot, { backgroundColor: dot }]} />}
      <Text style={[styles.chipLabel, { color: color.text }, on && { fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  );
}

/* ---------- Ring gauge ---------- */

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function Ring({ value, size = 42, stroke = 2.5, tone = color.ember, label }: { value: number; size?: number; stroke?: number; tone?: string; label?: ReactNode }) {
  const r = (size - stroke) / 2 - 0.5;
  const c = 2 * Math.PI * r;
  const props = useAnimatedProps(() => ({ strokeDashoffset: withSpring(c * (1 - Math.max(0, Math.min(100, value)) / 100), spring.gauge) }), [value, c]);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color.hairlineStrong} strokeWidth={stroke} fill="none" />
        <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={tone} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${c} ${c}`} animatedProps={props} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {typeof label === 'string' || label == null ? <T v="mono" style={{ fontSize: size * 0.32, fontWeight: '400' }}>{label ?? Math.round(value)}</T> : label}
    </View>
  );
}

export function DemandBars({ level }: { level: 1 | 2 | 3 }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 12, marginRight: 6 }}>
      {[1, 2, 3].map(i => <View key={i} style={{ width: 3, height: 3 + i * 3, borderRadius: 1, backgroundColor: i <= level ? color.text : color.textTertiary }} />)}
    </View>
  );
}

export function DemoBadge({ label = 'Demo data' }: { label?: string }) {
  return (
    <View style={styles.demo}>
      <T v="eyebrow" c={color.amber} style={{ fontSize: 11 }}>{label}</T>
    </View>
  );
}

export function Hairline({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: color.hairlineStrong }, style]} />;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> } & Pick<PressableProps, never>) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, minHeight: 56, borderRadius: 999, paddingHorizontal: space.xl },
  btnCompact: { minHeight: 44, paddingHorizontal: 16 },
  btnPrimary: { backgroundColor: paper.color.textPrimary },
  btnSecondary: { backgroundColor: color.hairline },
  btnDanger: { backgroundColor: color.hairline },
  btnLabel: { fontSize: 14.5, fontWeight: '700' },
  btnLabelPrimary: { fontWeight: '700', letterSpacing: 0.84, textTransform: 'uppercase', fontSize: 14 },
  iconBtn: { width: HIT, height: HIT, borderRadius: HIT / 2, alignItems: 'center', justifyContent: 'center' },
  seg: { flexDirection: 'row', padding: 3, backgroundColor: color.hairline, borderRadius: 999, gap: 2 },
  segItem: { flex: 1, height: 38, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  segOn: { backgroundColor: paper.color.textPrimary },
  segLabel: { fontSize: 13 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: 'transparent', backgroundColor: color.hairline, flexDirection: 'row', alignItems: 'center', gap: 7 },
  chipOn: { backgroundColor: color.hairlineFocus, borderColor: color.ember },
  chipLabel: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dot: { width: 7, height: 7, borderRadius: 4 },
  demo: { backgroundColor: paper.color.priorityFill, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  panel: { backgroundColor: color.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: color.hairline, padding: 20, gap: 14 },
});
