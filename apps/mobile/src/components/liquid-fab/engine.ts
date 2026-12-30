/**
 * Spring engine + choreography. Everything here runs on the UI thread.
 *
 * Why not withSpring? Reanimated 4 drops velocity that points away from a new
 * target, which kills mid-flight reversals and kicks. This keeps it, and drives
 * all springs from one loop that writes one shared value per frame.
 */
export type Phase = 'idle' | 'open' | 'arm' | 'live' | 'lock' | 'think' | 'reply';

export interface Geometry {
  W: number;
  H: number;
  /** FAB centre */
  fx: number;
  fy: number;
  pillW: number;
}

const NAMES = [
  'scrim', 'veil', 'P',
  'sx', 'sy', 'sw', 'sh', 'sr', 'gl', 'red', 'k', 'ox', 'oy', 'or', 'dk', 'pl', 'dx', 'dy', 'dr',
  'wo', 'wl', 'suck', 'fall', 'glow', 'lv', 'rg', 'ro', 'arm', 'aO', 'th',
  'px', 'pO', 'pR', 'lbO', 'lbX', 'xO', 'xR', 'mO', 'nO',
  'cp', 'ca', 'hO', 'lcO', 'lcY', 'lcP', 'lcK', 'dxO', 'lt', 'cm', 'hdO', 'acO', 'ctO', 'rt', 'wIn',
  // published by the loop, not springs
  'frac', 'clock', 'stx', 'sty',
] as const;
type Name = (typeof NAMES)[number];
export const K = Object.fromEntries(NAMES.map((n, i) => [n, i])) as Record<Name, number>;

export const MAX_ITEMS = 6;
export const MAX_ROWS = 5;
const ITEM0 = NAMES.length; // per item: y, scale, opacity, label
const ROW0 = ITEM0 + MAX_ITEMS * 4; // per row: opacity, y, skeleton, content
const COUNT = ROW0 + MAX_ROWS * 4;
export const itemAt = (i: number) => {
  'worklet';
  return ITEM0 + i * 4;
};
export const rowAt = (i: number) => {
  'worklet';
  return ROW0 + i * 4;
};

export const DOCK_H = 64;
export const FAB = 52;
export const CARD_PAD = 16;
export const LINE_BIG = 32;
export const WAVE = 40;
/** Size of the words while they are being said. */
export const LIVE_FONT = 25;
const TICK = 46;
const HOLD_MS = 260;
const CANCEL_AT = 100;
const DISARM_AT = 88; // short of CANCEL_AT, so a trembling finger cannot buzz twice
const LOCK_AT = 70;

type C = readonly [stiffness: number, zeta: number];
export const SPRINGS = {
  backdrop: [220, 1], pill: [460, 0.66], split: [560, 0.6], label: [380, 0.85], item: [420, 0.66], exit: [700, 1],
  press: [900, 0.7], shell: [430, 0.72], plasma: [120, 1], level: [300, 0.6], drag: [620, 0.8], lock: [600, 0.5],
  card: [300, 0.76], word: [460, 0.88], sparkX: [130, 0.85], sparkY: [230, 0.8], row: [480, 0.62],
  home: [260, 0.82], gulp: [520, 0.36],
} as const satisfies Record<string, C>;
const Z = SPRINGS;
const F: C = [700, 1];
const M: C = [380, 1];
const FF: C = [900, 1];

type Job = { at: number; i: number; t: number; c: C; v: number } | { at: number; i: -1; ev: string; n: number };

export type OutEvent = 'phase' | 'talkStart' | 'talkEnd' | 'settled' | 'haptic' | 'dropped';

export interface Sim {
  x: number[]; t: number[]; v: number[]; k: number[]; c: number[]; on: boolean[];
  q: Job[];
  out: [OutEvent, string][];
  clock: number; last: number; running: boolean;
  phase: Phase; g: Geometry; rm: boolean; items: number;
  wave: number[]; waveDirty: boolean; tickAt: number;
  axis: '' | 'x' | 'y'; armed: boolean; dirty: boolean;
  rows: number; actions: boolean; textH: number; sentAt: number;
  /** Height of the note under the rows; 0 without one. */
  footH: number;
}

const base = (g: Geometry) => {
  'worklet';
  const x = new Array<number>(COUNT).fill(0);
  x[K.P] = 1; x[K.sx] = g.fx; x[K.sy] = g.fy; x[K.sw] = FAB; x[K.sh] = FAB; x[K.sr] = 32;
  x[K.ox] = g.fx; x[K.oy] = g.fy; x[K.or] = FAB / 2; x[K.dx] = g.fx; x[K.dy] = g.fy;
  x[K.wl] = 20; x[K.rg] = 26; x[K.px] = g.fx; x[K.pO] = 1; x[K.lbX] = 10; x[K.xR] = -90;
  x[K.lcY] = 18; x[K.lt] = g.fy - 188; x[K.ctO] = 1; x[K.rt] = 88;
  for (let i = 0; i < MAX_ITEMS; i++) { x[itemAt(i)] = 30; x[itemAt(i) + 1] = 0.8; }
  for (let i = 0; i < MAX_ROWS; i++) { x[rowAt(i) + 1] = 16; x[rowAt(i) + 2] = 1; }
  return x;
};
export const initialValues = base;

export const createSim = (g: Geometry, items: number, rm: boolean): Sim => {
  'worklet';
  const x = base(g);
  return {
    x, t: x.slice(), v: x.map(() => 0), k: x.map(() => 300), c: x.map(() => 30), on: x.map(() => false),
    q: [], out: [], clock: 0, last: 0, running: false, phase: 'idle', g, rm, items,
    wave: new Array<number>(WAVE).fill(0), waveDirty: true, tickAt: 0, axis: '', armed: false, dirty: false,
    rows: 2, actions: false, textH: 19, sentAt: 0, footH: 0,
  };
};

/* ---------- primitives ---------- */
const go = (s: Sim, i: number, t: number, c: C, v: number) => {
  'worklet';
  s.t[i] = t;
  s.k[i] = c[0];
  s.c[i] = 2 * (s.rm ? 1 : c[1]) * Math.sqrt(c[0]);
  if (v && !s.rm) s.v[i] += v;
  s.on[i] = true;
};
/** Retarget spring `i`, after `d` ms, adding velocity `v`. Replaces anything queued for it. */
const T = (s: Sim, i: number, t: number, c: C, d = 0, v = 0) => {
  'worklet';
  s.q = s.q.filter((j) => j.i !== i);
  if (d > 0) s.q.push({ at: s.clock + d, i, t, c, v });
  else go(s, i, t, c, v);
};
/** Same, but keeps earlier jobs: use for a second beat on the same spring. */
const then = (s: Sim, i: number, t: number, c: C, d: number, v = 0) => {
  'worklet';
  s.q.push({ at: s.clock + d, i, t, c, v });
};
const put = (s: Sim, i: number, x: number) => {
  'worklet';
  s.q = s.q.filter((j) => j.i !== i);
  s.x[i] = x; s.t[i] = x; s.v[i] = 0; s.on[i] = false;
};
const later = (s: Sim, d: number, ev: string, n = 0) => {
  'worklet';
  s.q.push({ at: s.clock + d, i: -1, ev, n });
};
const emit = (s: Sim, e: OutEvent, a = '') => {
  'worklet';
  s.out.push([e, a]);
};
const setPhase = (s: Sim, p: Phase) => {
  'worklet';
  s.phase = p;
  emit(s, 'phase', p);
};

/* ---------- shared beats ---------- */
const ground = (s: Sim, on: boolean, veil: boolean, w = 0) => {
  'worklet';
  T(s, K.scrim, on ? 1 : 0, on ? Z.backdrop : [240, 1], on ? 0 : 60 + w);
  T(s, K.veil, on && veil ? 1 : 0, [200, 1], w);
};
const ring = (s: Sim, r: number, o: number, to: number) => {
  'worklet';
  if (s.rm) return;
  put(s, K.rg, r); put(s, K.ro, o);
  T(s, K.rg, to, [42, 1]); T(s, K.ro, 0, [36, 1]);
};
/** Clears content that is already invisible, so it can run underneath a new gesture. */
const clean = (s: Sim) => {
  'worklet';
  const b = base(s.g);
  const ids = [K.lt, K.cm, K.hdO, K.acO, K.ctO, K.suck, K.fall, K.wo, K.dr, K.th, K.dxO, K.lcK, K.lcP, K.lcO, K.lcY, K.rt, K.wIn, K.dx, K.dy];
  for (let i = ROW0; i < COUNT; i++) ids.push(i);
  ids.forEach((i) => put(s, i, b[i]));
  s.q = s.q.filter((j) => j.i !== -1);
  s.wave = s.wave.map(() => 0);
  s.waveDirty = true;
  s.dirty = false; s.rows = 2; s.actions = false; s.textH = 19; s.footH = 0;
};

/* ---------- tap: morph split ---------- */
const open = (s: Sim) => {
  'worklet';
  const { fx, pillW } = s.g;
  setPhase(s, 'open'); emit(s, 'haptic', 'light'); ground(s, true, false);
  T(s, K.k, 30, FF); then(s, K.k, 0, [240, 1], 150);
  T(s, K.sx, fx - 33 - pillW / 2, Z.pill); T(s, K.sw, pillW, Z.pill); T(s, K.sh, 48, Z.pill); T(s, K.gl, 0, F);
  T(s, K.px, fx - 33 - pillW + 26, Z.pill); T(s, K.pO, 1, F); T(s, K.pR, 180, Z.pill);
  T(s, K.lbO, 1, M, 80); T(s, K.lbX, 0, Z.label, 80);
  T(s, K.dk, 1, [420, 1], 50); T(s, K.or, 23, Z.split, 0, 90); T(s, K.xO, 1, Z.split, 90); T(s, K.xR, 0, Z.split, 60);
  for (let i = 0; i < s.items; i++) {
    const a = itemAt(i), d = 40 + i * 36;
    if (s.x[a + 2] < 0.05) { put(s, a, 30); put(s, a + 1, 0.8); put(s, a + 3, 0); }
    T(s, a, 0, Z.item, d); T(s, a + 1, 1, [520, 0.52], d); T(s, a + 2, 1, [320, 1], d); T(s, a + 3, 1, [260, 1], d + 60);
  }
};
const close = (s: Sim) => {
  'worklet';
  const { fx } = s.g;
  setPhase(s, 'idle'); ground(s, false, false);
  for (let i = 0; i < s.items; i++) {
    const a = itemAt(i), d = (s.items - 1 - i) * 18;
    T(s, a, 18, Z.exit, d); T(s, a + 1, 0.86, Z.exit, d); T(s, a + 2, 0, Z.exit, d); T(s, a + 3, 0, F, d);
  }
  T(s, K.k, 34, FF); then(s, K.k, 0, [240, 1], 120);
  T(s, K.lbO, 0, F); T(s, K.lbX, 10, F);
  T(s, K.sx, fx, Z.pill, 30); T(s, K.sw, FAB, Z.pill, 30); T(s, K.sh, FAB, Z.pill, 30); T(s, K.px, fx, Z.pill, 30); T(s, K.pR, 0, Z.pill, 30);
  T(s, K.dk, 0, [380, 1], 60); T(s, K.or, FAB / 2, Z.split, 60); T(s, K.xO, 0, F); T(s, K.xR, -90, F);
  T(s, K.pO, 0, F); then(s, K.pO, 1, M, 130);
};

/* ---------- hold: walkie-talkie ---------- */
const arm = (s: Sim) => {
  'worklet';
  setPhase(s, 'arm');
  T(s, K.P, 0.86, Z.press); put(s, K.arm, 0); T(s, K.aO, 1, F, 90); T(s, K.arm, 1.02, [200, 1]);
  later(s, HOLD_MS, 'commit');
};
const disarm = (s: Sim) => {
  'worklet';
  s.q = s.q.filter((j) => j.i !== -1);
  setPhase(s, 'idle'); T(s, K.aO, 0, F); T(s, K.P, 1, [600, 0.5]);
};
const commit = (s: Sim) => {
  'worklet';
  if (s.phase !== 'arm') return;
  const { W, fx, fy } = s.g;
  clean(s); s.dirty = true; s.axis = ''; s.armed = false; s.tickAt = s.clock;
  setPhase(s, 'live'); emit(s, 'haptic', 'medium'); emit(s, 'talkStart');
  T(s, K.P, 1, Z.gulp); T(s, K.arm, 1, F); T(s, K.aO, 0, [260, 1]); ring(s, 26, 0.9, 150);
  T(s, K.sx, W / 2, Z.shell); T(s, K.sw, W - 28, Z.shell); T(s, K.sy, fy, Z.shell); T(s, K.sh, DOCK_H, Z.shell); T(s, K.sr, 32, F);
  T(s, K.gl, 1, [1500, 1]); T(s, K.k, 12, [300, 1]); T(s, K.red, 0, F); T(s, K.dk, 0, F); T(s, K.ca, 0, F); T(s, K.cp, 0, F);
  T(s, K.pl, 1, Z.plasma); T(s, K.or, FAB / 2, Z.lock, 0, 120); T(s, K.glow, 1, [90, 1], 60);
  T(s, K.ox, fx, Z.drag); T(s, K.oy, fy, Z.drag); T(s, K.px, fx, F);
  T(s, K.pO, 0, F); T(s, K.pR, 90, F); T(s, K.mO, 1, [520, 0.6], 110); T(s, K.nO, 0, F); ground(s, true, true);
  put(s, K.wl, 20); T(s, K.wo, 1, M, 60); T(s, K.hdO, 1, M, 140); T(s, K.hO, 1, M, 300); T(s, K.lcO, 1, M, 160); T(s, K.lcY, 0, [420, 0.6], 160);
};
const lock = (s: Sim) => {
  'worklet';
  const { fx, fy } = s.g;
  setPhase(s, 'lock'); s.axis = ''; emit(s, 'haptic', 'rigid');
  T(s, K.lcK, 1, Z.lock); T(s, K.k, 12, [200, 1], 160); T(s, K.lcP, 1, F); T(s, K.lcO, 0, [300, 1], 280); T(s, K.lcY, -14, [300, 1], 280);
  T(s, K.ox, fx, Z.lock, 70); T(s, K.oy, fy, Z.lock, 70); T(s, K.or, FAB / 2, Z.lock, 70, 140);
  T(s, K.hO, 0, F); T(s, K.wl, 66, Z.drag); T(s, K.dxO, 1, [480, 0.6], 140); T(s, K.mO, 0, F, 40); T(s, K.nO, 1, Z.lock, 130);
};
const rubber = (v: number, m: number) => {
  'worklet';
  return v > -m ? v : -m - (1 - Math.exp((v + m) / 60)) * 16;
};
const drag = (s: Sim, dx: number, dy: number) => {
  'worklet';
  const far = Math.hypot(dx, dy);
  if (s.phase === 'arm') { if (far > 14) disarm(s); return; }
  if (s.phase !== 'live') return;
  const { fx, fy } = s.g;
  if (!s.axis && far > 10) s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  const cx = s.axis === 'x' ? rubber(Math.min(0, dx), CANCEL_AT) : 0;
  const cy = s.axis === 'y' ? rubber(Math.min(0, dy), LOCK_AT) : 0;
  const c = Math.min(1, -cx / CANCEL_AT), l = Math.min(1, -cy / LOCK_AT);
  T(s, K.ox, fx + cx, Z.drag); T(s, K.oy, fy + cy, Z.drag);
  T(s, K.cp, c, Z.drag); T(s, K.wl, 20 + c * 120, Z.drag); T(s, K.k, 12 + 16 * l, Z.drag); T(s, K.lcP, l, Z.drag); T(s, K.lcK, l * 0.55, Z.drag);
  const armed = s.armed ? -cx > DISARM_AT : c >= 1;
  if (armed !== s.armed) {
    s.armed = armed;
    emit(s, 'haptic', s.armed ? 'warning' : 'light');
    T(s, K.ca, s.armed ? 1 : 0, Z.lock); T(s, K.red, s.armed ? 1 : 0, [300, 1]);
  }
  if (l >= 1) lock(s);
};
/** The orb cools back into the + button. */
const cool = (s: Sim, d: number) => {
  'worklet';
  const e = Math.max(0, d - 60);
  T(s, K.lv, 0, F); T(s, K.pl, 0, [170, 1], d); T(s, K.glow, 0, [110, 1], d); T(s, K.mO, 0, F, e); T(s, K.nO, 0, F, e);
  put(s, K.pR, -120); T(s, K.pO, 1, M, d + 90); T(s, K.pR, 0, [320, 0.62], d + 90);
  T(s, K.hO, 0, F); T(s, K.lcO, 0, F); T(s, K.dxO, 0, F); T(s, K.cp, 0, F, d); T(s, K.ca, 0, F, d);
};
/** Card geometry always follows content, so late transcripts and 1..n changes just retarget it. */
const fitCard = (s: Sim, d = 0) => {
  'worklet';
  const { W, fy } = s.g;
  const rowsTop = 38 + s.textH + 10;
  const h = rowsTop + s.rows * 64 + (s.footH ? s.footH + 10 : 0) + (s.rows ? 8 : 6) + (s.actions ? 56 : 0);
  const bottom = fy - 48;
  T(s, K.sw, W - 32, Z.card, d); T(s, K.sx, W / 2, Z.card, d); T(s, K.sh, h, Z.card, d); T(s, K.sy, bottom - h / 2, Z.card, d);
  T(s, K.rt, rowsTop, Z.card, d);
  return bottom - h + 23;
};
const send = (s: Sim) => {
  'worklet';
  if (s.phase !== 'live' && s.phase !== 'lock') return;
  const { fx, fy } = s.g;
  setPhase(s, 'think'); emit(s, 'haptic', 'medium'); emit(s, 'talkEnd', 'send');
  s.sentAt = s.clock; s.rows = 2; s.actions = false;
  T(s, K.P, 0.82, Z.press); then(s, K.P, 1, Z.gulp, 90);
  T(s, K.suck, 1, FF); T(s, K.wo, 0, FF, 70); cool(s, 110);
  T(s, K.ox, fx, Z.drag); T(s, K.oy, fy, Z.drag); T(s, K.k, 38, F); then(s, K.k, 0, [200, 1], 250);
  const dot = fitCard(s, 50);
  T(s, K.sr, 26, Z.card, 50); T(s, K.red, 0, F);
  put(s, K.dx, s.x[K.ox]); put(s, K.dy, s.x[K.oy]);
  T(s, K.dr, 8, [400, 1], 50); then(s, K.dr, 3.6, [160, 0.7], 300); T(s, K.dx, 36, Z.sparkX, 70); T(s, K.dy, dot, Z.sparkY, 70, -260);
  T(s, K.cm, 1, Z.word, 30); T(s, K.th, 1, [120, 1], 200);
  for (let i = 0; i < 2; i++) { const a = rowAt(i), d = 240 + i * 80; T(s, a, 1, M, d); T(s, a + 1, 0, Z.row, d); }
};
/** Other rows while the card is up, e.g. a choice was made: same card, no new beat. */
const refit = (s: Sim, n: number) => {
  'worklet';
  const rows = Math.min(MAX_ROWS, n);
  if (rows === s.rows) return; // leave the entrance stagger alone
  s.rows = rows;
  T(s, K.dy, fitCard(s), Z.card);
  for (let i = 0; i < MAX_ROWS; i++) {
    const a = rowAt(i), on = i < rows;
    T(s, a, on ? 1 : 0, M); T(s, a + 1, on ? 0 : 16, Z.row);
    if (on) { T(s, a + 2, 0, [200, 1]); T(s, a + 3, 1, Z.row); }
  }
};
const resolve = (s: Sim, n: number) => {
  'worklet';
  if (s.phase === 'reply') { refit(s, n); return; }
  if (s.phase !== 'think') return;
  const wait = s.sentAt + 620 - s.clock; // let the card finish forming first
  if (wait > 0) { s.q = s.q.filter((j) => !('ev' in j && j.ev === 'resolve')); later(s, wait, 'resolve', n); return; }
  setPhase(s, 'reply'); emit(s, 'haptic', 'success');
  s.rows = Math.min(MAX_ROWS, n); s.actions = true;
  T(s, K.dy, fitCard(s), Z.card); T(s, K.th, 0, [60, 1]); T(s, K.dr, 3.6, Z.gulp, 0, 70); T(s, K.acO, 1, [300, 0.8], 160 + s.rows * 60);
  for (let i = 0; i < MAX_ROWS; i++) {
    const a = rowAt(i), d = i * 90, on = i < s.rows;
    T(s, a, on ? 1 : 0, M, on ? d : 0); T(s, a + 1, on ? 0 : 16, Z.row, d);
    if (on) { T(s, a + 2, 0, [200, 1], d); T(s, a + 3, 1, Z.row, d); }
  }
};
/** `interrupted`: the system or the app took the recording; the person did not cancel it. */
const cancel = (s: Sim, interrupted = false) => {
  'worklet';
  if (s.phase !== 'live' && s.phase !== 'lock') return;
  const { fx, fy } = s.g;
  setPhase(s, 'idle'); emit(s, 'haptic', 'warning'); emit(s, 'talkEnd', interrupted ? 'interrupted' : 'cancel');
  T(s, K.fall, 1, [120, 1]); cool(s, 200); T(s, K.wo, 0, [200, 1], 160);
  T(s, K.ox, fx, [300, 0.5], 60); T(s, K.oy, fy, [300, 0.5], 60); T(s, K.hdO, 0, FF); T(s, K.ctO, 0, FF); T(s, K.wIn, 1, [260, 1]);
  T(s, K.sx, fx, Z.home, 190); T(s, K.sw, FAB, Z.home, 190); T(s, K.sh, FAB, Z.home, 190);
  T(s, K.gl, 0, [260, 1], 330); T(s, K.red, 0, [200, 1], 260); T(s, K.k, 0, [200, 1], 300); T(s, K.P, 1, Z.gulp, 430, 2.4);
  ground(s, false, false, 110);
};
const dismiss = (s: Sim, ok: boolean) => {
  'worklet';
  if (s.phase !== 'reply' && s.phase !== 'think') return;
  const { fx, fy } = s.g;
  s.q = s.q.filter((j) => j.i !== -1);
  setPhase(s, 'idle'); emit(s, 'haptic', ok ? 'success' : 'light');
  T(s, K.ctO, 0, [2600, 1]); T(s, K.acO, 0, FF); T(s, K.th, 0, F); T(s, K.k, 34, F, 40); then(s, K.k, 0, [200, 1], 360);
  T(s, K.sx, fx, Z.home, 40); T(s, K.sy, fy, Z.home, 40); T(s, K.sw, FAB, [300, 0.86], 40); T(s, K.sh, FAB, [300, 0.86], 40); T(s, K.sr, 32, Z.home, 40);
  T(s, K.gl, 0, [300, 1], 230); T(s, K.dx, fx, Z.sparkY, 20); T(s, K.dy, fy, Z.sparkY, 20); T(s, K.dr, 0, [300, 1], 180);
  T(s, K.P, 1, Z.gulp, 330, ok ? 4 : 2.4);
  if (ok) later(s, 300, 'ring');
  ground(s, false, false);
};

/* ---------- input ---------- */
export type Action =
  | 'down' | 'up' | 'abort' | 'drag' | 'close' | 'openDial' | 'lockTalk'
  | 'send' | 'cancel' | 'dismiss' | 'apply' | 'resolve' | 'text' | 'foot' | 'line' | 'geometry'
  | 'interrupt' | 'stop';

export const act = (s: Sim, a: Action, x: number, y: number) => {
  'worklet';
  switch (a) {
    case 'down':
      if (s.phase === 'idle') arm(s);
      else T(s, K.P, 0.9, Z.press);
      break;
    case 'up':
      if (s.phase === 'arm') { disarm(s); open(s); }
      else if (s.phase === 'live') { if (s.armed) cancel(s); else send(s); }
      else T(s, K.P, 1, Z.gulp); // the phase changed under the finger
      break;
    case 'abort':
      if (s.phase === 'arm') disarm(s);
      else if (s.phase === 'live') cancel(s, true);
      else T(s, K.P, 1, Z.gulp);
      break;
    case 'drag': drag(s, x, y); break;
    case 'openDial': if (s.phase === 'idle') open(s); break;
    case 'lockTalk': if (s.phase === 'idle') { s.phase = 'arm'; commit(s); lock(s); } break;
    case 'close': T(s, K.P, 1, Z.gulp); if (s.phase === 'open') close(s); break;
    case 'send': T(s, K.P, 1, Z.gulp); send(s); break;
    case 'cancel': cancel(s); break;
    case 'interrupt':
      if (s.phase === 'arm') disarm(s);
      else if (s.phase === 'open') close(s);
      else cancel(s, true); // live or locked only
      break;
    case 'stop':
      if (s.phase === 'arm') disarm(s);
      else if (s.phase === 'think' || s.phase === 'reply') dismiss(s, false);
      else cancel(s);
      break;
    case 'dismiss': T(s, K.P, 1, Z.gulp); dismiss(s, false); break;
    case 'apply': dismiss(s, true); break;
    case 'resolve': resolve(s, x); break;
    case 'text':
      if (x > 0 && Math.abs(x - s.textH) > 0.5) {
        s.textH = x;
        if (s.phase === 'think' || s.phase === 'reply') T(s, K.dy, fitCard(s), Z.card);
      }
      break;
    case 'foot':
      if (Math.abs(x - s.footH) > 0.5) {
        s.footH = x;
        if (s.phase === 'think' || s.phase === 'reply') T(s, K.dy, fitCard(s), Z.card);
      }
      break;
    case 'line': if (s.phase === 'live' || s.phase === 'lock') T(s, K.lt, s.g.fy - 188 - x * LINE_BIG, [260, 0.8]); break;
  }
};

const fire = (s: Sim, ev: string, n: number) => {
  'worklet';
  if (ev === 'commit') commit(s);
  else if (ev === 'resolve') resolve(s, n);
  else if (ev === 'ring') ring(s, 28, 0.55, 120);
};

/** Advance by one frame. Returns false when everything is at rest and the loop can stop. */
export const step = (s: Sim, now: number, level: number): boolean => {
  'worklet';
  const dt = s.last ? Math.min(34, Math.max(0, now - s.last)) : 16;
  s.last = now;
  s.clock += dt;
  if (s.q.length) {
    const due = s.q.filter((j) => j.at <= s.clock).sort((a, b) => a.at - b.at);
    if (due.length) {
      s.q = s.q.filter((j) => j.at > s.clock);
      due.forEach((j) => ('ev' in j ? fire(s, j.ev, j.n) : go(s, j.i, j.t, j.c, j.v)));
    }
  }
  const talking = s.phase === 'live' || s.phase === 'lock';
  if (talking && s.clock - s.tickAt >= TICK) {
    s.tickAt = s.clock - ((s.clock - s.tickAt) % TICK);
    go(s, K.lv, Math.max(0, Math.min(1, level)), Z.level, 0);
    s.wave = [Math.max(0, Math.min(1, s.x[K.lv] * 1.05)), ...s.wave.slice(0, WAVE - 1)];
    s.waveDirty = true;
  }
  const n = Math.max(1, Math.ceil(dt / 2)), h = dt / 1000 / n;
  let moving = false;
  for (let i = 0; i < COUNT; i++) {
    if (!s.on[i]) continue;
    let x = s.x[i], v = s.v[i];
    const t = s.t[i], k = s.k[i], c = s.c[i];
    for (let j = 0; j < n; j++) { v += (-k * (x - t) - c * v) * h; x += v * h; }
    if (Math.abs(x - t) < 2e-3 && Math.abs(v) < 2e-2) { x = t; v = 0; s.on[i] = false; } else moving = true;
    s.x[i] = x; s.v[i] = v;
  }
  if (talking) s.x[K.frac] = Math.min(1, (s.clock - s.tickAt) / TICK);
  if (!s.rm) s.x[K.clock] = (s.clock / 1000) % 600; // frozen: no plasma drift, no hint wobble
  const vx = s.v[K.ox], vy = s.v[K.oy], sp = Math.hypot(vx, vy), am = s.rm || !sp ? 0 : Math.min(0.3, sp / 3600) / sp;
  s.x[K.stx] = vx * am; s.x[K.sty] = vy * am;
  const alive = moving || s.q.length > 0 || talking || s.phase === 'think';
  if (!alive && s.phase === 'idle' && s.dirty) { clean(s); emit(s, 'settled'); }
  return alive;
};
