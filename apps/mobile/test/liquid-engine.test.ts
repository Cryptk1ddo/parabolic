/**
 * The LiquidFab engine on its own: phases, what it tells React, and springs that come to rest.
 * Time is stepped at 16 ms, as frames would.
 */
import { describe, expect, it } from 'vitest';
import { act, createSim, K, LIVE_FONT, rowAt, step, WAVE, type Action, type Geometry, type OutEvent, type Phase, type Sim } from '@/components/liquid-fab/engine';

const G: Geometry = { W: 412, H: 915, fx: 366, fy: 835, pillW: 144 };

function engine(rm = false) {
  const s = createSim(G, 4, rm);
  let now = 0;
  let level = 0;
  const run = (ms: number) => { for (let t = 0; t < ms; t += 16) step(s, (now += 16), level); };
  const send = (a: Action, x = 0, y = 0) => act(s, a, x, y);
  const events = (name: OutEvent) => s.out.filter(([e]) => e === name).map(([, v]) => v);
  return {
    s, run, send, events,
    loud: (v: number) => { level = v; },
    /** Runs until the loop would stop; fails if it never does. */
    rest() {
      for (let i = 0; i < 2000; i++) if (!step(s, (now += 16), level)) return;
      throw new Error('did not come to rest');
    },
    hold() { send('down'); run(272); },
    lockUp() { send('down'); run(272); send('drag', 0, -80); },
    /** Hold, release, and have the answer come with `n` rows. */
    reply(n = 1) { send('down'); run(272); send('up'); send('resolve', n); run(700); },
  };
}
type E = ReturnType<typeof engine>;

const enter: Record<Phase, (e: E) => void> = {
  idle: () => {},
  open: e => { e.send('down'); e.send('up'); },
  arm: e => { e.send('down'); e.run(48); },
  live: e => e.hold(),
  lock: e => e.lockUp(),
  think: e => { e.hold(); e.send('up'); },
  reply: e => e.reply(),
};
const PHASES = Object.keys(enter) as Phase[];
const from = (p: Phase) => { const e = engine(); enter[p](e); expect(e.s.phase).toBe(p); e.s.out = []; return e; };

describe('tap', () => {
  it('opens on the way up and closes on the next tap, without starting a recording', () => {
    const e = engine();
    e.send('down');
    expect(e.s.phase).toBe('arm');
    e.run(100);
    e.send('up');
    expect(e.s.phase).toBe('open');
    e.run(1000);
    e.send('down');
    e.send('close');
    expect(e.s.phase).toBe('idle');
    e.rest();
    expect(e.events('talkStart')).toEqual([]);
    expect(e.events('settled')).toEqual([]);
  });
});

describe('hold', () => {
  it('starts talking once, at 260 ms', () => {
    const e = engine();
    e.send('down');
    e.run(240);
    expect(e.events('talkStart')).toEqual([]);
    e.run(48);
    expect(e.s.phase).toBe('live');
    e.run(2000);
    expect(e.events('talkStart')).toHaveLength(1);
  });

  it('sends on release', () => {
    const e = from('live');
    e.send('up');
    expect(e.s.phase).toBe('think');
    expect(e.events('talkEnd')).toEqual(['send']);
  });

  it('arms cancel at 100 to the left and disarms on the way back', () => {
    const e = from('live');
    e.send('drag', -100, 0);
    expect(e.s.armed).toBe(true);
    e.send('drag', -40, 0);
    expect(e.s.armed).toBe(false);
    e.send('up');
    expect(e.events('talkEnd')).toEqual(['send']);
  });

  it('a finger trembling on the cancel line buzzes once', () => {
    const e = from('live');
    for (const dx of [-101, -95, -102, -89, -101]) e.send('drag', dx, 0);
    expect(e.s.armed).toBe(true);
    expect(e.events('haptic').filter((h) => h === 'warning')).toHaveLength(1);
    e.send('drag', -88, 0);
    expect(e.s.armed).toBe(false);
  });

  it('cancels when released armed', () => {
    const e = from('live');
    e.send('drag', -120, 0);
    e.send('up');
    expect(e.s.phase).toBe('idle');
    expect(e.events('talkEnd')).toEqual(['cancel']);
  });

  it('locks 70 up, ignores the lifting finger, and sends on Send', () => {
    const e = from('live');
    e.send('drag', 0, -70);
    expect(e.s.phase).toBe('lock');
    e.send('up');
    expect(e.s.phase).toBe('lock');
    expect(e.events('talkEnd')).toEqual([]);
    e.send('send');
    expect(e.events('talkEnd')).toEqual(['send']);
  });

  it('follows one axis: a drag mostly left does not lock, and one right or down does nothing', () => {
    const e = from('live');
    e.send('drag', -80, -75);
    expect(e.s.phase).toBe('live');
    const f = from('live');
    f.send('drag', 120, 0);
    f.send('drag', 0, 120);
    expect([f.s.phase, f.s.armed]).toEqual(['live', false]);
  });

  it('a finger that wanders over 14 while arming disarms, and nothing is recorded', () => {
    const e = from('arm');
    e.send('drag', 15, 0);
    expect(e.s.phase).toBe('idle');
    e.run(600);
    expect(e.events('talkStart')).toEqual([]);
  });

  it('releases the press when the phase changed under the finger', () => {
    const e = from('live');
    e.send('cancel');
    e.s.t[K.P] = 0.86;
    e.s.out = [];
    e.send('up');
    expect(e.s.t[K.P]).toBe(1);
    expect(e.s.phase).toBe('idle');
    expect(e.s.out).toEqual([]);
  });
});

describe('when the system takes over', () => {
  it('an aborted touch interrupts a held recording', () => {
    const e = from('live');
    e.send('abort');
    expect(e.events('talkEnd')).toEqual(['interrupted']);
  });

  it('an aborted touch leaves a locked recording running', () => {
    const e = from('lock');
    e.send('abort');
    expect(e.s.phase).toBe('lock');
    expect(e.events('talkEnd')).toEqual([]);
  });

  it.each<[Phase, Phase, string[]]>([
    ['idle', 'idle', []], ['open', 'idle', []], ['arm', 'idle', []], ['live', 'idle', ['interrupted']],
    ['lock', 'idle', ['interrupted']], ['think', 'think', []], ['reply', 'reply', []],
  ])('interrupt in %s ends in %s', (p, to, talk) => {
    const e = from(p);
    e.send('interrupt');
    expect(e.s.phase).toBe(to);
    expect(e.events('talkEnd')).toEqual(talk);
  });

  it.each<[Phase, Phase, string[]]>([
    ['idle', 'idle', []], ['open', 'open', []], ['arm', 'idle', []], ['live', 'idle', ['cancel']],
    ['lock', 'idle', ['cancel']], ['think', 'idle', []], ['reply', 'idle', []],
  ])('stop in %s ends in %s', (p, to, talk) => {
    const e = from(p);
    e.send('stop');
    expect(e.s.phase).toBe(to);
    expect(e.events('talkEnd')).toEqual(talk);
  });
});

describe('the card', () => {
  it('waits until 620 ms after Send before it opens', () => {
    const e = from('think');
    e.send('resolve', 1);
    e.run(592);
    expect(e.s.phase).toBe('think');
    e.run(48);
    expect(e.s.phase).toBe('reply');
  });

  it('refits to other rows in place, with no new phase or haptic', () => {
    const e = from('reply');
    e.run(1000);
    e.s.out = [];
    const h = e.s.t[K.sh]!;
    e.send('resolve', 3);
    expect(e.s.t[K.sh]).toBe(h + 128);
    e.rest();
    for (const i of [0, 1, 2]) expect([e.s.x[rowAt(i)], e.s.x[rowAt(i) + 1], e.s.x[rowAt(i) + 2], e.s.x[rowAt(i) + 3]]).toEqual([1, 0, 0, 1]);
    e.send('resolve', 1);
    e.rest();
    expect(e.s.t[K.sh]).toBe(h);
    expect(e.s.x[rowAt(2)]).toBe(0);
    expect(e.s.out).toEqual([]);
  });

  it('leaves the entrance stagger alone when the rows are the same', () => {
    const e = from('think');
    e.send('resolve', 2);
    e.run(608);
    const queued = e.s.q.length;
    e.send('resolve', 2);
    expect(e.s.q).toHaveLength(queued);
  });

  it('grows by the note and 10 more, and shrinks back without it', () => {
    const e = from('reply');
    const h = e.s.t[K.sh]!;
    e.send('foot', 34);
    expect(e.s.t[K.sh]).toBe(h + 44);
    e.send('foot', 0);
    expect(e.s.t[K.sh]).toBe(h);
  });

  it('keeps a note measured while thinking', () => {
    const e = from('reply');
    const h = e.s.t[K.sh]!;
    const f = from('think');
    f.send('foot', 17);
    f.send('resolve', 1);
    f.run(700);
    expect(f.s.t[K.sh]).toBe(h + 27);
  });
});

describe('coming to rest', () => {
  const paths: Record<string, (e: E) => void> = {
    'tap cancelled hold': e => { enter.arm(e); e.send('abort'); },
    'open and close': e => { enter.open(e); e.send('close'); },
    'slide to cancel': e => { e.hold(); e.send('drag', -120, 0); e.send('up'); },
    'interrupted': e => { e.hold(); e.send('abort'); },
    'locked cancel': e => { e.lockUp(); e.send('cancel'); },
    'discard': e => { e.reply(); e.send('dismiss'); },
    'apply': e => { e.reply(2); e.send('apply'); },
    'stop while thinking': e => { enter.think(e); e.send('stop'); },
    'back through accessibility': e => { e.send('lockTalk'); e.send('cancel'); },
  };
  it.each(Object.keys(paths))('%s ends idle, finite, and says "settled" once after talking', name => {
    const e = engine();
    paths[name]!(e);
    e.rest();
    expect(e.s.phase).toBe('idle');
    expect(e.s.x.every(Number.isFinite)).toBe(true);
    const talked = e.events('talkStart').length > 0;
    expect(e.events('settled')).toHaveLength(talked ? 1 : 0);
    e.run(500);
    expect(e.events('settled')).toHaveLength(talked ? 1 : 0);
  });
});

describe('Reduce Motion', () => {
  it('freezes the clock', () => {
    const e = engine(true);
    e.hold();
    e.run(1000);
    expect(e.s.x[K.clock]).toBe(0);
    const f = engine();
    f.hold();
    expect(f.s.x[K.clock]).toBeGreaterThan(0);
  });
});

describe('the wave', () => {
  it('stays flat in silence and moves on from the newest sample when loud', () => {
    const e = from('live');
    e.run(500);
    expect(e.s.wave).toEqual(new Array(WAVE).fill(0));
    e.loud(1);
    e.run(200);
    const newest = e.s.wave[0]!;
    expect(newest).toBeGreaterThan(0);
    e.loud(0);
    e.run(48);
    expect(e.s.wave.indexOf(newest)).toBeGreaterThan(0);
  });
});

it('draws the live words at 25', () => expect(LIVE_FONT).toBe(25));
