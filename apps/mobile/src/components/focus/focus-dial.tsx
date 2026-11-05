import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedProps, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { paper } from '@/design/paper-tokens';
import { dragToMinutes, turnsAt, type Snap } from '@/state/focus';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const V = 300;
const C = V / 2;
const R = 124;
const W = 22;

/** The arc from 12 clockwise over `f` of a turn, as an SVG path. */
function arc(f: number): string {
  'worklet';
  if (f <= 0.001) return `M${C} ${C - R}`;
  if (f >= 0.999) return `M${C} ${C - R} A${R} ${R} 0 1 1 ${C} ${C + R} A${R} ${R} 0 1 1 ${C} ${C - R}`;
  const a = 2 * Math.PI * f;
  return `M${C} ${C - R} A${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${C + R * Math.sin(a)} ${C - R * Math.cos(a)}`;
}

/**
 * The Focus dial (Paper: "Round 8 / Focus"): a face of `face` minutes with the time left as a thick arc from 12, a mark
 * for the next fixed event, and, while setting up, a handle at the arc's end to drag the length.
 * `sweep` (0..1) scales the arc for the opening draw.
 */
export function FocusDial(p: {
  size: number; minutes: number; face: number; tone: string; eventAt: number | null; sweep: SharedValue<number>;
  snaps: Snap[]; draggable: boolean; onDrag: (min: number) => void; onDragStart: () => void; children: ReactNode;
}) {
  const f = useSharedValue(p.minutes / p.face);
  useEffect(() => {
    f.set(withTiming(p.minutes / p.face, { duration: 260, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }));
  }, [p.minutes, p.face, f]);

  const arcProps = useAnimatedProps(() => ({ d: arc(f.get() * p.sweep.get()) }));
  const handleProps = useAnimatedProps(() => {
    const a = 2 * Math.PI * f.get() * p.sweep.get();
    return { cx: C + R * Math.sin(a), cy: C - R * Math.cos(a), opacity: p.draggable ? p.sweep.get() : 0 };
  });

  const last = useSharedValue(p.minutes);
  const scale = p.size / V;
  const { face, snaps, draggable } = p;
  const pan = usePanGesture({
    enabled: draggable,
    minDistance: 0,
    maxPointers: 1,
    onActivate: () => {
      'worklet';
      last.set(Math.round(f.get() * face));
      scheduleOnRN(p.onDragStart);
    },
    onUpdate: e => {
      'worklet';
      const t = turnsAt(e.x / scale - C, e.y / scale - C);
      const prev = last.get();
      let m = dragToMinutes(t, face, snaps);
      // Crossing 12 doesn't wrap: dragging back past it holds the shortest length, forward past it the longest.
      if (prev <= 15 && m >= face - 15) m = 5;
      else if (prev >= face - 15 && m <= 15) m = face;
      if (m !== prev) {
        last.set(m);
        scheduleOnRN(p.onDrag, m);
      }
    },
  });

  const eventLine = p.eventAt == null ? null : (() => {
    const a = 2 * Math.PI * p.eventAt;
    const at = (r: number) => ({ x: C + r * Math.sin(a), y: C - r * Math.cos(a) });
    const i = at(R - 16);
    const o = at(R + 26);
    return <Line x1={i.x} y1={i.y} x2={o.x} y2={o.y} stroke={paper.color.accentCobalt} strokeWidth={4} strokeLinecap="round" />;
  })();

  return (
    <GestureDetector gesture={pan}>
      <View style={{ width: p.size, height: p.size }}>
        <Svg width={p.size} height={p.size} viewBox={`0 0 ${V} ${V}`}>
          <Circle cx={C} cy={C} r={146} fill="none" stroke="#DCE8FF33" strokeWidth={5}
            strokeDasharray={`1.3 ${(2 * Math.PI * 146) / 60 - 1.3}`} transform={`rotate(-90.25 ${C} ${C})`} />
          <Circle cx={C} cy={C} r={R} fill="none" stroke="#DCE8FF14" strokeWidth={W} />
          <AnimatedPath animatedProps={arcProps} fill="none" stroke={p.tone} strokeWidth={W} strokeLinecap="round" />
          {eventLine}
          <AnimatedCircle animatedProps={handleProps} r={15} fill={paper.color.fabFill} />
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">{p.children}</View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: 2 },
});
