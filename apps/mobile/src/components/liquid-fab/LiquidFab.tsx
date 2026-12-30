import { memo, type ComponentRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { AccessibilityInfo, AppState, BackHandler, PixelRatio, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Canvas, Fill, Group, Image as SkiaImage, Path, Rect, Shader, Skia } from '@shopify/react-native-skia';
import { GestureDetector, GestureStateManager, useManualGesture, type GestureTouchEvent } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, Easing, FadeInDown, FadeOut, ReduceMotion, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { paper } from '../../design/paper-tokens';
import { useBakedBackdrop } from './backdrop';
import {
  act, CARD_PAD, createSim, initialValues, itemAt, K, LINE_BIG, LIVE_FONT, MAX_ITEMS, MAX_ROWS, rowAt, step, WAVE,
  type Action, type Geometry, type OutEvent, type Phase, type Sim,
} from './engine';
import { liquidEffect } from './shader';

export interface FabItem { key: string; title: string; subtitle?: string; icon: ReactNode }
export interface FabChange { key: string; title: string; subtitle?: string; tag?: string; icon?: ReactNode }
export interface LiquidFabHandle {
  /** Ends whatever is under way: cancels a recording, drops a card, releases a press. */
  stop(): void;
}

export interface LiquidFabProps {
  /** The screen. It is wrapped so it can recede and be blurred behind the FAB. */
  children: ReactNode;
  /** Dial actions, bottom first. Max 6. */
  items: FabItem[];
  addLabel?: string;
  /** Mic level 0..1. Write to it from your recorder; it is sampled every 46 ms on the UI thread. */
  level: SharedValue<number>;
  /** Live transcript. Reset it in onTalkStart, not onTalkEnd. */
  transcript: string;
  /** null while the assistant is thinking. Set it to open the card. */
  changes: FabChange[] | null;
  /** Text shown when `changes` is empty, or to override "n changes ready". */
  message?: string;
  onAdd: () => void;
  /** `at` is where the finger was, when there was one. */
  onSelect: (key: string, at?: { x: number; y: number }) => void;
  onTalkStart: () => void;
  /** `interrupted`: the system or the app took the recording; the person did not cancel it. */
  onTalkEnd: (reason: 'send' | 'cancel', interrupted?: boolean) => void;
  /** Return false to refuse: the card stays. */
  onApply: () => boolean | void;
  onDiscard: () => void;
  bottomInset?: number;
  /** Extra distance from the right edge. */
  rightInset?: number;
  /** Takes the button and everything it shows off the screen. `children` stay. */
  hidden?: boolean;
  /** Whether the card offers its main button. Default: there is at least one change. */
  canApply?: boolean;
  /** Overrides "Apply change" / "Apply n changes". */
  applyLabel?: string;
  /** A reason or warning under the rows. */
  note?: string;
  /** Replaces "Listening" and "Hands-free". */
  talkStatus?: { held: string; locked: string };
  /** Adds an Adjust button to the card. */
  onAdjust?: () => void;
  /** Makes each change row pressable. */
  onChangePress?: (key: string) => void;
  /** Everything from the last recording has left the screen. */
  onSettled?: () => void;
  ref?: Ref<LiquidFabHandle>;
}

type X = SharedValue<number[]>;
const clamp = (v: number) => {
  'worklet';
  return Math.max(0, Math.min(1, v));
};
const path = (d: string) => Skia.Path.MakeFromSVGString(d)!;
const GLYPH = {
  plus: path('M12 5V19M5 12H19'),
  close: path('M7 7L17 17M17 7L7 17'),
  micBody: path('M12 3A3 3 0 0 1 15 6V11A3 3 0 0 1 9 11V6A3 3 0 0 1 12 3Z'),
  micStand: path('M5 11A7 7 0 0 0 19 11M12 18V21'),
  send: path('M12 19V5M6 11L12 5L18 11'),
  shackle: path('M8 12V8A4 4 0 0 1 16 8V12'),
  body: path('M7.5 11H16.5A2.5 2.5 0 0 1 19 13.5V18.5A2.5 2.5 0 0 1 16.5 21H7.5A2.5 2.5 0 0 1 5 18.5V13.5A2.5 2.5 0 0 1 7.5 11Z'),
  trash: path('M4 7H20M10 11V17M14 11V17M6 7L7 20H17L18 7M9 7V4H15V7'),
};
const line = { style: 'stroke', strokeWidth: 2, strokeCap: 'round', strokeJoin: 'round' } as const;
const PILL_W = 144;

/** The only entry point into the engine. Runs on the UI thread. A hook of its own: React Compiler skips a component that holds a recursive function. */
const useDispatch = ({ x, wave, sim, level, g, count, rm, onEvent }: {
  x: X; wave: X; sim: SharedValue<Sim | null>; level: SharedValue<number>; g: Geometry; count: number; rm: boolean; onEvent: (e: OutEvent, a: string) => void;
}) => useMemo(() => {
  function publish(s: Sim) {
    'worklet';
    x.set(s.x.slice());
    if (s.waveDirty) { s.waveDirty = false; wave.set(s.wave); }
    if (s.out.length) {
      const out = s.out;
      s.out = [];
      out.forEach(([e, a]) => scheduleOnRN(onEvent, e, a));
    }
  }
  function loop(now: number) {
    'worklet';
    const s = sim.get();
    if (!s) return;
    const alive = step(s, now, level.get());
    publish(s);
    if (alive) requestAnimationFrame(loop);
    else { s.running = false; s.last = 0; }
  }
  return (a: Action, ax = 0, ay = 0) => {
    'worklet';
    let s = sim.get();
    if (!s) { s = createSim(g, count, rm); sim.set(s); }
    if (a === 'geometry') {
      s.items = count; s.rm = rm;
      if (s.g.W === g.W && s.g.H === g.H && s.g.fx === g.fx && s.g.fy === g.fy) return;
      const wave0 = s.wave, running = s.running, was = s.phase;
      s = createSim(g, count, rm); s.wave = wave0.map(() => 0); s.running = running; sim.set(s);
      if (was !== 'idle') { s.out.push(['phase', 'idle']); s.out.push(['settled', '']); }
      if (was === 'live' || was === 'lock') s.out.push(['talkEnd', 'interrupted']);
      if (was === 'think' || was === 'reply') s.out.push(['dropped', '']);
      publish(s);
      return;
    }
    act(s, a, ax, ay);
    if (!s.running) { s.running = true; s.last = 0; requestAnimationFrame(loop); }
  };
}, [g, count, rm, level, onEvent, sim, wave, x]);

export function LiquidFab(props: LiquidFabProps) {
  const { children, items, addLabel = 'Add a task', level, transcript, changes, message, bottomInset = 0, rightInset = 0, hidden = false, note, talkStatus, onAdjust, onChangePress, applyLabel, ref } = props;
  const { width: W, height: H } = useWindowDimensions();
  const g = useMemo<Geometry>(() => ({ W, H, fx: W - 46 - rightInset, fy: H - 56 - bottomInset, pillW: PILL_W }), [W, H, bottomInset, rightInset]);
  const rm = useReducedMotion();
  const count = Math.min(items.length, MAX_ITEMS);

  const [phase, setPhase] = useState<Phase>('idle');
  const [content, setContent] = useState(false);
  const screen = useRef<ComponentRef<typeof View>>(null);
  const { image, capture } = useBakedBackdrop(screen, W, H);

  /* one published frame + one published waveform. Everything on screen derives from these two */
  const x = useSharedValue<number[]>(initialValues(g));
  const wave = useSharedValue<number[]>(new Array<number>(WAVE).fill(0));
  const sim = useSharedValue<Sim | null>(null);

  const cb = useRef(props);
  useLayoutEffect(() => { cb.current = props; });
  const onEvent = useCallback((e: OutEvent, a: string) => {
    if (e === 'phase') { setPhase(a as Phase); if (a === 'arm') void capture(); }
    else if (e === 'talkStart') { setContent(true); cb.current.onTalkStart(); }
    else if (e === 'talkEnd') cb.current.onTalkEnd(a === 'send' ? 'send' : 'cancel', a === 'interrupted');
    else if (e === 'dropped') cb.current.onDiscard();
    else if (e === 'settled') { setContent(false); cb.current.onSettled?.(); }
    else haptic(a);
  }, [capture]);

  const dispatch = useDispatch({ x, wave, sim, level, g, count, rm, onEvent });
  const run = useCallback((a: Action, n = 0) => scheduleOnUI(dispatch, a, n, 0), [dispatch]);

  useEffect(() => { run('geometry'); }, [run]);
  // the loop returns as soon as there is no sim
  useEffect(() => () => { scheduleOnUI(() => { 'worklet'; sim.set(null); }); }, [sim]);
  useEffect(() => { if ((phase === 'think' || phase === 'reply') && changes) run('resolve', changes.length); }, [phase, changes, run]);
  useEffect(() => { if (hidden) run('interrupt'); }, [hidden, run]);
  useEffect(() => { if (!note) run('foot', 0); }, [note, run]);
  useImperativeHandle(ref, () => ({ stop: () => run('stop') }), [run]);

  const leave = useCallback(() => {
    if (phase === 'open') run('close');
    else if (phase === 'live' || phase === 'lock') run('cancel');
    else if (phase === 'reply' || phase === 'think') { run('dismiss'); cb.current.onDiscard(); }
  }, [phase, run]);
  useEffect(() => {
    if (phase === 'idle') return;
    const app = AppState.addEventListener('change', (st) => { if (st === 'background' || st === 'inactive') run('interrupt'); });
    // an armed press has nothing to go back from, and a hidden button leaves Back to whatever covers it
    const back = Platform.OS === 'web' || phase === 'arm' || hidden ? null
      : BackHandler.addEventListener('hardwareBackPress', () => { leave(); return true; });
    return () => { app.remove(); back?.remove(); };
  }, [phase, hidden, leave, run]);

  /** The card's own surface is drawn, not a view, so a tap between its controls lands on the backdrop. It must not discard. */
  const onBackdrop = (e?: GestureResponderEvent) => {
    const { pageX = NaN, pageY = NaN } = e?.nativeEvent ?? {}, v = x.get();
    if (phase === 'reply' && Math.abs(pageX - v[K.sx]) <= v[K.sw] / 2 && Math.abs(pageY - v[K.sy]) <= v[K.sh] / 2) return;
    leave();
  };

  /* ---------- gesture ---------- */
  const start = useSharedValue<[number, number]>([0, 0]);
  const held = useSharedValue(false); // did this touch start on an idle FAB?
  const discard = useCallback(() => cb.current.onDiscard(), []);
  const touches = useMemo(() => ({
    onTouchesDown: (e: GestureTouchEvent) => {
      'worklet';
      const t = e.allTouches[0];
      if (e.numberOfTouches > 1 || !t) return;
      GestureStateManager.activate(e.handlerTag);
      start.set([t.absoluteX, t.absoluteY]);
      const p = sim.get()?.phase ?? 'idle';
      held.set(p === 'idle');
      dispatch('down');
    },
    onTouchesMove: (e: GestureTouchEvent) => {
      'worklet';
      const t = e.allTouches[0];
      if (t && held.get()) dispatch('drag', t.absoluteX - start.get()[0], t.absoluteY - start.get()[1]);
    },
    onTouchesUp: (e: GestureTouchEvent) => {
      'worklet';
      if (e.numberOfTouches > 0 && e.allTouches.length > e.changedTouches.length) return;
      const p = sim.get()?.phase;
      if (held.get()) { if (p !== 'lock') dispatch('up'); }
      else if (p === 'open') dispatch('close');
      else if (p === 'lock') dispatch('send');
      else if (p === 'reply' || p === 'think') { dispatch('dismiss'); scheduleOnRN(discard); }
      else dispatch('close'); // nothing to do but release the press
      held.set(false);
      GestureStateManager.deactivate(e.handlerTag);
    },
    onTouchesCancel: (e: GestureTouchEvent) => {
      'worklet';
      dispatch('abort');
      held.set(false);
      GestureStateManager.fail(e.handlerTag);
    },
  }), [discard, dispatch, held, sim, start]);
  const gesture = useManualGesture(touches);

  /* ---------- liquid ---------- */
  const dpr = Math.min(PixelRatio.get(), 3);
  const uniforms = useDerivedValue(() => {
    const v = x.get(), P = v[K.P], one = v[K.sw] < 70 ? P : 1, lv = clamp(v[K.lv]), w = wave.get();
    return {
      U: [
        v[K.sx], v[K.sy], (v[K.sw] / 2) * one, (v[K.sh] / 2) * one,
        v[K.sr], v[K.gl], v[K.red], Math.max(0, v[K.k]),
        v[K.ox], v[K.oy], Math.max(1, v[K.or] * P * (1 + 0.09 * lv * v[K.pl])), v[K.dk],
        v[K.pl], lv, v[K.clock], v[K.glow],
        v[K.stx], v[K.sty], v[K.dx], v[K.dy],
        Math.max(0, v[K.dr]), v[K.rg], v[K.ro], v[K.arm],
        v[K.wl], v[K.wo], v[K.suck], v[K.fall],
        v[K.frac], v[K.th], dpr, 0,
        v[K.aO], v[K.ca], 0, 0,
      ],
      W: w,
    };
  });
  /* dirty rect: only pixels the liquid can touch are shaded */
  const dirty = useDerivedValue(() => {
    const v = x.get(), r = v[K.or] + 4, pad = v[K.glow] > 0.02 || v[K.ro] > 0.01 ? 130 : v[K.th] > 0.01 ? 44 : 14;
    let l = Math.min(v[K.sx] - v[K.sw] / 2 - 44, v[K.ox] - r - pad), R = Math.max(v[K.sx] + v[K.sw] / 2 + 44, v[K.ox] + r + pad);
    let t = Math.min(v[K.sy] - v[K.sh] / 2 - 44, v[K.oy] - r - pad), b = Math.max(v[K.sy] + v[K.sh] / 2 + 44, v[K.oy] + r + pad);
    if (v[K.dr] > 0.05) { l = Math.min(l, v[K.dx] - 60); R = Math.max(R, v[K.dx] + 60); t = Math.min(t, v[K.dy] - 60); b = Math.max(b, v[K.dy] + 60); }
    l = Math.max(0, l); t = Math.max(0, t);
    return { x: l, y: t, width: Math.min(W, R) - l, height: Math.min(H, b) - t };
  });

  /* ---------- styles ---------- */
  const recede = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.045 * x.get()[K.scrim] }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: clamp(x.get()[K.scrim]), transform: [{ scale: 1.05 - 0.045 * x.get()[K.scrim] }] }));
  /* the blurred snapshot moves exactly like the scrim; it fades in if it lands late */
  const shown = useSharedValue(0);
  useEffect(() => { shown.set(image ? withTiming(1, { duration: 90 }) : 0); }, [image, shown]);
  const cover = useDerivedValue(() => clamp(x.get()[K.scrim]) * shown.get());
  const zoom = useDerivedValue(() => {
    const s = 1.05 - 0.045 * x.get()[K.scrim];
    return [{ translateX: W / 2 }, { translateY: H / 2 }, { scale: s }, { translateX: -W / 2 }, { translateY: -H / 2 }];
  });
  const label = useAnimatedStyle(() => ({ opacity: clamp(x.get()[K.lbO]), transform: [{ translateX: x.get()[K.px] + 19 + x.get()[K.lbX] }] }));
  const hint = useAnimatedStyle(() => {
    const v = x.get();
    return { opacity: clamp(v[K.hO]) * (1 - clamp(v[K.cp] * 2.4)), transform: [{ translateX: -v[K.cp] * 34 - (1 + Math.sin(v[K.clock] * 3.8)) * 2.5 }] };
  });
  const undo = useAnimatedStyle(() => ({ opacity: clamp(x.get()[K.ca]) * clamp(x.get()[K.wo]) * clamp(1 - x.get()[K.fall] * 1.8), transform: [{ translateX: (1 - x.get()[K.ca]) * -10 }] }));
  const header = useAnimatedStyle(() => {
    const v = x.get(), L = v[K.sx] - v[K.sw] / 2, top = v[K.sy] - v[K.sh] / 2, m = v[K.cm], y0 = v[K.lt] - 26;
    return { opacity: clamp(v[K.hdO] * v[K.ctO]), transform: [{ translateX: 22 + (L + 34 - 22) * m }, { translateY: y0 + (top + 15 - y0) * m }] };
  });
  const card = useAnimatedStyle(() => {
    const v = x.get();
    return { opacity: clamp(v[K.ctO]), transform: [{ translateX: v[K.sx] - v[K.sw] / 2 }, { translateY: v[K.sy] - v[K.sh] / 2 }] };
  });
  const actions = useAnimatedStyle(() => ({ opacity: clamp(x.get()[K.acO]), transform: [{ translateY: x.get()[K.sh] - 60 + (1 - x.get()[K.acO]) * 16 }] }));

  const status = phase === 'think' ? 'Thinking' : phase === 'lock' ? (talkStatus?.locked ?? 'Hands-free')
    : phase === 'reply' ? (message ?? (changes?.length === 1 ? '1 change ready' : changes?.length ? `${changes.length} changes ready` : 'Nothing to change')) : (talkStatus?.held ?? 'Listening');
  const rows = changes ?? [];
  const busy = phase !== 'idle' && phase !== 'arm';
  const cardW = W - 32;
  const canApply = props.canApply ?? rows.length > 0;
  const primary = rows.length === 0 ? 'Done' : !canApply ? null : applyLabel ?? (rows.length === 1 ? 'Apply change' : `Apply ${rows.length} changes`);
  const dismissable = phase === 'open' || phase === 'reply';

  const said = phase === 'think' ? status : phase === 'reply' ? [status, rows[0]?.title, rows[0]?.subtitle].filter(Boolean).join('. ') : '';
  const announced = useRef<Phase>('idle');
  useEffect(() => {
    if (announced.current === phase) return;
    announced.current = phase;
    if (said) AccessibilityInfo.announceForAccessibility(said);
  }, [phase, said]);

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.fill, recede]} importantForAccessibility={busy && !hidden ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={busy && !hidden}>
        <View ref={screen} collapsable={false} style={styles.fill}>{children}</View>
      </Animated.View>

      <View style={[StyleSheet.absoluteFill, hidden && styles.hidden]} pointerEvents={hidden ? 'none' : 'box-none'}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={hidden}>
      <Animated.View style={[StyleSheet.absoluteFill, scrim]} pointerEvents="none">
        <View style={[StyleSheet.absoluteFill, styles.scrim]} />
      </Animated.View>
      {busy && <Pressable style={StyleSheet.absoluteFill} onPress={dismissable ? onBackdrop : undefined}
        accessible={dismissable} accessibilityRole={dismissable ? 'button' : undefined} accessibilityLabel={dismissable ? 'Close' : undefined} />}

      <View style={StyleSheet.absoluteFill} pointerEvents="none"><Canvas style={StyleSheet.absoluteFill}>
        {image && (
          <Group opacity={cover} transform={zoom}><SkiaImage image={image} x={0} y={0} width={W} height={H} fit="fill" /></Group>
        )}
        <Capsule x={x} g={g} />
        <Rect rect={dirty}><Shader source={liquidEffect} uniforms={uniforms} /></Rect>
        <Glyph x={x} at={(v) => { 'worklet'; return [v[K.px], v[K.pO] < 0.01 || v[K.px] === g.fx ? v[K.oy] : g.fy, v[K.P] * (0.6 + 0.4 * v[K.pO]), v[K.pR], v[K.pO]]; }}>
          <Path path={GLYPH.plus} color={paper.color.bg} {...line} />
        </Glyph>
        <Glyph x={x} at={(v) => { 'worklet'; return [v[K.ox], v[K.oy], v[K.P] * (0.5 + 0.5 * v[K.xO]), v[K.xR], v[K.xO]]; }}>
          <Path path={GLYPH.close} color={paper.color.textPrimary} {...line} />
        </Glyph>
        <Glyph x={x} at={(v) => { 'worklet'; return [v[K.ox], v[K.oy], v[K.P] * (0.5 + 0.5 * v[K.mO] + 0.08 * v[K.lv]), 0, v[K.mO]]; }}>
          <Path path={GLYPH.micBody} color={paper.color.textPrimary} /><Path path={GLYPH.micBody} color={paper.color.textPrimary} {...line} /><Path path={GLYPH.micStand} color={paper.color.textPrimary} {...line} />
        </Glyph>
        <Glyph x={x} at={(v) => { 'worklet'; return [v[K.ox], v[K.oy] + (1 - v[K.nO]) * 9, 0.6 + 0.4 * v[K.nO], 0, v[K.nO]]; }}>
          <Path path={GLYPH.send} color={paper.color.textPrimary} {...line} strokeWidth={2.4} />
        </Glyph>
        <Glyph x={x} at={(v) => { 'worklet'; return [39 - (1 - v[K.dxO]) * 16, g.fy, (0.6 + 0.4 * v[K.dxO]) * 0.8, (1 - v[K.dxO]) * -90, v[K.dxO]]; }}>
          <Path path={GLYPH.close} color={paper.color.textPrimary} {...line} />
        </Glyph>
        <Glyph x={x} at={(v) => { 'worklet'; return [38, g.fy, (0.7 + 0.3 * v[K.cp] + 0.25 * v[K.ca]) * 0.78, -14 * v[K.ca], clamp(v[K.cp] * 1.6) * v[K.wo] * clamp(1 - v[K.fall] * 1.8)]; }}>
          <Path path={GLYPH.trash} color={paper.color.danger} {...line} />
        </Glyph>
      </Canvas></View>

      <Animated.Text style={[styles.addLabel, { top: g.fy - 10 }, label]} pointerEvents="none">{addLabel}</Animated.Text>
      <Animated.Text style={[styles.undo, { top: g.fy - 8 }, undo]} pointerEvents="none">Release to cancel</Animated.Text>
      <Animated.Text style={[styles.hint, { top: g.fy - 63 }, hint]} pointerEvents="none">{'‹  Slide to cancel'}</Animated.Text>

      {content && (
        <>
          <Animated.View style={[styles.header, { width: cardW - 50 }, header]} pointerEvents="none">
            <Animated.Text key={status} entering={FadeInDown.duration(180)} exiting={FadeOut.duration(120)} style={styles.status}>{status}</Animated.Text>
          </Animated.View>
          <Transcript text={transcript} x={x} W={W} fy={g.fy} run={run} />
          <Animated.View style={[styles.card, { width: cardW, height: H }, card]} pointerEvents={phase === 'reply' ? 'box-none' : 'none'}>
            {phase === 'reply' && !!transcript && <View style={styles.said} accessible accessibilityLabel={`You said: ${transcript}`} />}
            {Array.from({ length: Math.max(2, Math.min(rows.length, MAX_ROWS)) }, (_, i) => {
              const change = rows[i], more = i === MAX_ROWS - 1 && rows.length > MAX_ROWS ? rows.length - MAX_ROWS + 1 : 0;
              return (
                <Row key={i} i={i} x={x} shimmer={phase === 'think'} change={change} more={more} hint={canApply ? 'Adjust' : 'Choose'}
                  onPress={onChangePress && phase === 'reply' && change && !more ? () => cb.current.onChangePress?.(change.key) : undefined} />
              );
            })}
            {!!note && phase !== 'live' && phase !== 'lock' && <Note text={note} x={x} rows={Math.min(rows.length, MAX_ROWS)} run={run} />}
            <Animated.View style={[styles.actions, actions]} importantForAccessibility={phase === 'reply' ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={phase !== 'reply'}>
              {rows.length > 0 && (
                <Pressable style={({ pressed }) => [styles.btn, styles.ghost, pressed && styles.pressed]} accessibilityRole="button" onPress={leave}>
                  <Text style={styles.ghostText} numberOfLines={1} maxFontSizeMultiplier={1.3}>Discard</Text>
                </Pressable>
              )}
              {!!onAdjust && (
                <Pressable style={({ pressed }) => [styles.btn, styles.ghost, !primary && styles.grow, pressed && styles.pressed]} accessibilityRole="button" onPress={() => cb.current.onAdjust?.()}>
                  <Text style={styles.ghostText} numberOfLines={1} maxFontSizeMultiplier={1.3}>Adjust</Text>
                </Pressable>
              )}
              {!!primary && (
                <Pressable style={({ pressed }) => [styles.btn, styles.primary, pressed && styles.pressed]} accessibilityRole="button"
                  onPress={rows.length ? () => { if (cb.current.onApply() !== false) run('apply'); } : leave}>
                  <Text style={styles.primaryText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{primary}</Text>
                </Pressable>
              )}
            </Animated.View>
          </Animated.View>
        </>
      )}

      {items.slice(0, MAX_ITEMS).map((it, i) => (
        <DialItem key={it.key} item={it} i={i} x={x} g={g} enabled={phase === 'open'} onPress={(e) => {
          run('close');
          const { pageX, pageY } = e?.nativeEvent ?? {};
          cb.current.onSelect(it.key, typeof pageX === 'number' && typeof pageY === 'number' ? { x: pageX, y: pageY } : undefined);
        }} />
      ))}
      {phase === 'open' && (
        <Pressable style={{ position: 'absolute', left: g.fx - 33 - PILL_W, top: g.fy - 24, width: PILL_W, height: 48 }} accessibilityRole="button" accessibilityLabel={addLabel}
          onPress={() => { run('close'); cb.current.onAdd(); }} />
      )}
      {phase === 'lock' && <Pressable style={{ position: 'absolute', left: 14, top: g.fy - 26, width: 52, height: 52 }} accessibilityRole="button" accessibilityLabel="Cancel recording" onPress={() => run('cancel')} />}

      <GestureDetector gesture={gesture}>
        <View style={{ position: 'absolute', left: g.fx - 30, top: g.fy - 30, width: 60, height: 60 }} collapsable={false}>
          {/* the role sits on the inner view: on web, Gesture Handler skips pointer capture for role=button */}
          <View style={styles.hit} accessible accessibilityRole="button" testID="liquid-fab"
          accessibilityLabel={phase === 'open' ? 'Close' : phase === 'lock' ? 'Send' : phase === 'reply' || phase === 'think' ? 'Discard' : 'Open quick actions'} accessibilityHint={busy ? undefined : 'Hold to add a task by voice'}
          accessibilityActions={busy ? [{ name: 'activate' }] : [{ name: 'activate' }, { name: 'talk', label: 'Add a task by voice' }]}
          onAccessibilityAction={(e) => {
            // no touch went down, so the page has not been snapshotted yet
            if (!busy) void capture();
            if (e.nativeEvent.actionName === 'talk') run('lockTalk');
            else if (phase === 'lock') run('send');
            else if (busy) leave();
            else run('openDial');
            }} />
        </View>
      </GestureDetector>
      </View>
    </View>
  );
}

/* ---------- pieces ---------- */
function Glyph({ x, at, children }: { x: X; at: (v: number[]) => number[]; children: ReactNode }) {
  const transform = useDerivedValue(() => {
    const [px, py, s, r] = at(x.get());
    return [{ translateX: px }, { translateY: py }, { scale: (s * 22) / 24 }, { rotate: (r * Math.PI) / 180 }, { translateX: -12 }, { translateY: -12 }];
  });
  const opacity = useDerivedValue(() => clamp(at(x.get())[4]));
  return <Group transform={transform} opacity={opacity}>{children}</Group>;
}

const CAP = Skia.RRectXY(Skia.XYWHRect(-26, 0, 52, 108), 26, 26);
function Capsule({ x, g }: { x: X; g: Geometry }) {
  const transform = useDerivedValue(() => [{ translateX: g.fx }, { translateY: g.fy - 154 + x.get()[K.lcY] }]);
  const opacity = useDerivedValue(() => clamp(x.get()[K.lcO]) * (1 - clamp(x.get()[K.cp] * 2)));
  const fill = useDerivedValue(() => ({ x: -26, y: (1 - x.get()[K.lcP]) * 108, width: 52, height: 108 }));
  const lift = useDerivedValue(() => [{ translateY: -5 * (1 - x.get()[K.lcK]) }]);
  return (
    <Group transform={transform} opacity={opacity} clip={CAP}>
      <Fill color={paper.color.surfaceChip} />
      <Rect rect={fill} color={paper.color.stripPlanned} />
      <Group transform={[{ translateX: -10 }, { translateY: 14 }, { scale: 20 / 24 }]}>
        <Group transform={lift}><Path path={GLYPH.shackle} color={paper.color.textPrimary} {...line} /></Group>
        <Path path={GLYPH.body} color={paper.color.textPrimary} />
      </Group>
    </Group>
  );
}

const DialItem = memo(function DialItem({ item, i, x, g, enabled, onPress }: { item: FabItem; i: number; x: X; g: Geometry; enabled: boolean; onPress: (e?: GestureResponderEvent) => void }) {
  const a = itemAt(i);
  const row = useAnimatedStyle(() => ({ opacity: clamp(x.get()[a + 2]), transform: [{ translateY: x.get()[a] }] }));
  const icon = useAnimatedStyle(() => ({ transform: [{ scale: x.get()[a + 1] }] }));
  const text = useAnimatedStyle(() => ({ opacity: clamp(x.get()[a + 3]), transform: [{ translateX: (1 - x.get()[a + 3]) * 18 }] }));
  return (
    <Animated.View style={[styles.item, { right: g.W - g.fx - 21, top: g.fy - 101 - i * 60 }, row]} pointerEvents={enabled ? 'auto' : 'none'} accessibilityElementsHidden={!enabled} importantForAccessibility={enabled ? 'auto' : 'no-hide-descendants'}>
      <Pressable style={styles.itemIn} accessibilityRole="button" accessibilityLabel={item.title} accessibilityHint={item.subtitle} onPress={onPress} hitSlop={6}>
        {({ pressed }) => (
          <>
            <Animated.View style={[styles.itemText, text]}>
              <Text style={styles.title}>{item.title}</Text>
              {!!item.subtitle && <Text style={styles.sub}>{item.subtitle}</Text>}
            </Animated.View>
            <Animated.View style={[styles.itemIcon, pressed && styles.itemPressed, icon]}>{item.icon}</Animated.View>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
});

function Row({ i, x, change, more, shimmer, onPress, hint }: { i: number; x: X; change?: FabChange; more: number; shimmer: boolean; onPress?: () => void; hint: string }) {
  const a = rowAt(i);
  const row = useAnimatedStyle(() => ({ opacity: clamp(x.get()[a]), transform: [{ translateY: x.get()[K.rt] + i * 64 + x.get()[a + 1] }] }));
  const body = useAnimatedStyle(() => ({ opacity: clamp(x.get()[a + 3]), transform: [{ translateY: (1 - x.get()[a + 3]) * 9 }] }));
  const icon = useAnimatedStyle(() => ({ transform: [{ scale: 0.4 + 0.6 * x.get()[a + 3] }] }));
  const p = useSharedValue(0);
  useEffect(() => {
    if (shimmer) p.set(withRepeat(withTiming(1, { duration: 1150, easing: Easing.linear, reduceMotion: ReduceMotion.System }), -1));
    else { cancelAnimation(p); p.set(withTiming(0, { duration: 160 })); }
    return () => cancelAnimation(p);
  }, [shimmer, p]);
  const sweep = useAnimatedStyle(() => ({ opacity: clamp(x.get()[a + 2]) * Math.sin(p.get() * Math.PI) * 0.5, transform: [{ translateX: -140 + p.get() * 420 }, { skewX: '-14deg' }] }));
  const inner = change && (more ? <Text style={styles.rowTitle} maxFontSizeMultiplier={1.2}>{`+${more} more`}</Text> : (
    <>
      {change.icon && <Animated.View style={[styles.rowIcon, icon]}>{change.icon}</Animated.View>}
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>{change.title}</Text>
        {!!change.subtitle && <Text style={styles.rowSub} numberOfLines={2} maxFontSizeMultiplier={1.2}>{change.subtitle}</Text>}
      </View>
      {!!change.tag && <Text style={styles.tag} maxFontSizeMultiplier={1.2}>{change.tag}</Text>}
    </>
  ));
  return (
    <Animated.View style={[styles.row, row]} pointerEvents={change ? 'auto' : 'none'}>
      <Animated.View style={[styles.sweep, sweep]}><View style={styles.sweepA} /><View style={styles.sweepB} /></Animated.View>
      {change && (
        <Animated.View style={[styles.rowBody, body]}>
          {onPress ? (
            <Pressable style={({ pressed }) => [styles.rowIn, pressed && styles.pressed]} accessibilityRole="button"
              accessibilityLabel={[change.title, change.subtitle].filter(Boolean).join(', ')} accessibilityHint={hint} onPress={onPress}>{inner}</Pressable>
          ) : <View style={styles.rowIn}>{inner}</View>}
        </Animated.View>
      )}
    </Animated.View>
  );
}

function Note({ text, x, rows, run }: { text: string; x: X; rows: number; run: (a: Action, n?: number) => void }) {
  const style = useAnimatedStyle(() => ({ opacity: clamp(x.get()[K.acO]), transform: [{ translateY: x.get()[K.rt] + rows * 64 }] }));
  return <Animated.Text style={[styles.note, style]} accessibilityLiveRegion="polite" onLayout={(e) => run('foot', e.nativeEvent.layout.height)}>{text}</Animated.Text>;
}

type Pt = { x: number; y: number };
/**
 * Each word is laid out twice off-screen (live size, card size) by the native text engine,
 * then a single visible copy travels between the two slots. Layout runs per new word, never per frame.
 */
const Transcript = memo(function Transcript({ text, x, W, fy, run }: { text: string; x: X; W: number; fy: number; run: (a: Action, n?: number) => void }) {
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const [A, setA] = useState<Pt[]>([]);
  const [B, setB] = useState<Pt[]>([]);
  const put = (set: typeof setA, i: number, p: Pt) => set((o) => (o[i] && o[i].x === p.x && o[i].y === p.y ? o : Object.assign(o.slice(), { [i]: p })));
  const last = A[words.length - 1] ?? A[A.length - 1];
  const line_ = last ? Math.round(last.y / LINE_BIG) : 0;
  useEffect(() => { run('line', line_); }, [line_, run]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[styles.measure, { width: W - 40 }]} accessible={false} importantForAccessibility="no-hide-descendants">
        {words.map((w, i) => <Text key={i} style={styles.big} onLayout={(e) => put(setA, i, { x: e.nativeEvent.layout.x, y: e.nativeEvent.layout.y })}>{w}</Text>)}
      </View>
      <View style={[styles.measure, { width: W - 32 - CARD_PAD * 2 }]} accessible={false} importantForAccessibility="no-hide-descendants" onLayout={(e) => run('text', e.nativeEvent.layout.height)}>
        {words.map((w, i) => <Text key={i} style={styles.small} onLayout={(e) => put(setB, i, { x: e.nativeEvent.layout.x, y: e.nativeEvent.layout.y })}>{w}</Text>)}
      </View>
      {/* read out as one sentence from the card, not word by word */}
      <View style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {words.map((w, i) => (A[i] && B[i] ? <Word key={i} text={w} a={A[i]} b={B[i]} x={x} fy={fy} /> : null))}
      </View>
    </View>
  );
});

const Word = memo(function Word({ text, a, b, x, fy }: { text: string; a: Pt; b: Pt; x: X; fy: number }) {
  const p = useSharedValue(0);
  useEffect(() => { p.set(withSpring(1, { stiffness: 240, damping: 23, mass: 1 })); }, [p]);
  const { x: ax, y: ay } = a, { x: bx, y: by } = b;
  const style = useAnimatedStyle(() => {
    const v = x.get(), q = p.get(), m = v[K.cm], mm = clamp(m), L = v[K.sx] - v[K.sw] / 2, top = v[K.sy] - v[K.sh] / 2, lt = v[K.lt];
    const X0 = 22 + ax, Y0 = lt + ay, X1 = L + CARD_PAD + bx, Y1 = top + 38 + by;
    // older lines dim as new ones push them up; only the last three stay visible
    const below = Math.max(0, (fy - 188 - Y0) / LINE_BIG);
    const age = Math.max(0, 1 - 0.4 * below) ;
    return {
      opacity: clamp(q * 1.4) * clamp(v[K.ctO]) * (age + (0.78 - age) * mm) * (1 - 0.8 * Math.sin(mm * Math.PI)),
      transform: [{ translateX: X0 + (X1 - X0) * m }, { translateY: Y0 + (Y1 - Y0) * m + (1 - q) * 14 + v[K.wIn] * 24 }, { scale: (1 - 0.4 * m) * (0.94 + 0.06 * q) }],
    };
  });
  return <Animated.Text style={[styles.big, styles.word, style]}>{text}</Animated.Text>;
});

function haptic(kind: string) {
  if (Platform.OS === 'web') return;
  const ok = () => {};
  if (kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(ok);
  else if (kind === 'warning') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(ok);
  else Haptics.impactAsync(kind === 'rigid' ? Haptics.ImpactFeedbackStyle.Rigid : kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(ok);
}

const styles = StyleSheet.create({
  hit: { flex: 1, borderRadius: 30 },
  hidden: { opacity: 0 },
  root: { flex: 1, backgroundColor: paper.color.bg, overflow: 'hidden' },
  fill: { flex: 1 },
  // `bg` at 90%
  scrim: { backgroundColor: 'rgba(2,4,8,0.9)' },
  addLabel: { position: 'absolute', left: 0, fontSize: 15, lineHeight: 20, fontWeight: '600', color: paper.color.bg },
  hint: { position: 'absolute', left: 26, fontSize: 13, lineHeight: 18, fontWeight: '500', color: paper.color.textSecondary },
  undo: { position: 'absolute', left: 54, fontSize: 13, lineHeight: 16, fontWeight: '600', color: paper.color.danger },
  header: { position: 'absolute', left: 0, top: 0, height: 16 },
  status: { position: 'absolute', left: 0, top: 0, fontSize: 13, lineHeight: 16, fontWeight: '500', color: paper.color.textSecondary },
  card: { position: 'absolute', left: 0, top: 0 },
  said: { position: 'absolute', left: CARD_PAD, right: CARD_PAD, top: 38, height: 19 },
  note: { position: 'absolute', left: CARD_PAD, right: CARD_PAD, top: 0, fontSize: 13, lineHeight: 17, color: paper.color.textSecondary },
  row: { position: 'absolute', left: CARD_PAD, right: CARD_PAD, top: 0, height: 56, borderRadius: 16, backgroundColor: paper.color.stripTrack, overflow: 'hidden' },
  rowBody: { flex: 1 },
  rowIn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 },
  rowIcon: { width: 32, height: 32, borderRadius: 12, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 15, lineHeight: 18, fontWeight: '600', color: paper.color.textPrimary },
  rowSub: { fontSize: 13, lineHeight: 16, color: paper.color.textSecondary },
  tag: { fontSize: 11, fontWeight: '600', color: paper.color.textSecondary },
  sweep: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 130, backgroundColor: paper.color.bufferStripe },
  sweepA: { position: 'absolute', left: 22, right: 22, top: 0, bottom: 0, backgroundColor: paper.color.bufferStripe },
  sweepB: { position: 'absolute', left: 46, right: 46, top: 0, bottom: 0, backgroundColor: paper.color.bufferStripe },
  actions: { position: 'absolute', left: CARD_PAD, right: CARD_PAD, top: 0, height: 44, flexDirection: 'row', gap: 8 },
  btn: { height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  ghost: { backgroundColor: paper.color.surfaceChip },
  primary: { flex: 1, backgroundColor: paper.color.textPrimary, paddingHorizontal: 8 },
  grow: { flex: 1 },
  pressed: { opacity: 0.7 },
  ghostText: { fontSize: 15, fontWeight: '600', color: paper.color.textPrimary },
  primaryText: { fontSize: 15, fontWeight: '600', color: paper.color.bg },
  item: { position: 'absolute', height: 42 },
  itemIn: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 42 },
  itemText: { alignItems: 'flex-end' },
  itemIcon: { width: 42, height: 42, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  itemPressed: { backgroundColor: paper.color.stripPlanned },
  title: { fontSize: 15, lineHeight: 19, fontWeight: '600', color: paper.color.textPrimary },
  sub: { fontSize: 11, lineHeight: 14, color: paper.color.textSecondary },
  measure: { position: 'absolute', left: 0, top: 0, flexDirection: 'row', flexWrap: 'wrap', opacity: 0 },
  big: { fontSize: LIVE_FONT, lineHeight: LINE_BIG, fontWeight: '500', letterSpacing: -0.4, color: paper.color.textPrimary, marginRight: 6 },
  small: { fontSize: 15, lineHeight: 19, fontWeight: '500', letterSpacing: -0.24, marginRight: 3.6 },
  word: { position: 'absolute', left: 0, top: 0, marginRight: 0, transformOrigin: 'top left' },
});
