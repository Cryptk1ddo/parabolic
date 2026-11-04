/** Readiness scenarios (spec section 9). Comparisons are on day-level readiness. */
import type { ReadinessScenario } from './types';
import { nights, type NightSpec, type WorldSpec } from './world';

export const USUAL: NightSpec = { asleep: '7h30', onset: '23:30', hrv: 64, rhr: 56 };
export const SHORT: NightSpec = { asleep: '5h', onset: '02:00', hrv: 64, rhr: 56 };
export const LONG: NightSpec = { ...USUAL, asleep: '9h', onset: '22:00' };
/** `n` usual nights with day-to-day variation. */
export const base = (n: number): NightSpec[] => nights(n, USUAL);
const times = (n: number, night: NightSpec): NightSpec[] => nights(n, night, { wobble: false });

/** A world on Tuesday 20 Oct 2026 at 10:40, Rome. */
export const day = (list: NightSpec[], extra: Partial<WorldSpec> = {}): WorldSpec => ({ date: '2026-10-20', clock: '10:40', nights: list, ...extra });

export const READINESS_SCENARIOS: ReadinessScenario[] = [
  { name: 'reads a short night lower than a usual one',
    world: day([...base(27), SHORT]), expect: { kind: 'lower_than', other: day([...base(27), USUAL]) } },
  { name: 'reads three short nights lower than one',
    world: day([...base(25), ...times(3, SHORT)]), expect: { kind: 'lower_than', other: day([...base(27), SHORT]) }, todo: 'item 6: sleep debt' },
  { name: 'restores readiness only partly after one long night',
    world: day([...base(23), ...times(4, SHORT), LONG]), expect: { kind: 'lower_than', other: day([...base(27), LONG]) }, todo: 'item 6: sleep debt' },
  { name: 'counts at least seven hours as sleep need',
    world: day(nights(28, { asleep: '6h', onset: '01:00', hrv: 64, rhr: 56 })), expect: { kind: 'lower_than', other: day(base(28)) }, todo: 'item 6: sleep need' },
  { name: 'treats missing HRV as neutral, not poor',
    world: day(times(28, { ...USUAL, hrv: null })), expect: { kind: 'not_lower_than', other: day(times(28, USUAL)) } },
  { name: 'is less confident without HRV',
    world: day(times(28, { ...USUAL, hrv: null })), expect: { kind: 'less_confident_than', other: day(times(28, USUAL)) } },
  { name: 'reads a day with no wearable as neutral',
    world: day([]), expect: { kind: 'readiness_is', value: 65 } },
  { name: 'ignores an HRV dip inside the smallest worthwhile change',
    world: day([...base(27), { ...USUAL, hrv: 63 }]), expect: { kind: 'equal_to', other: day([...base(27), USUAL]) }, todo: 'item 6: SWC band' },
  { name: 'reads a large HRV drop lower than usual',
    world: day([...base(27), { ...USUAL, hrv: 45 }]), expect: { kind: 'lower_than', other: day([...base(27), USUAL]) } },
  { name: 'raises strain after days of high resting HR and low HRV',
    world: day([...base(25), ...times(3, { ...USUAL, rhr: 64, hrv: 50 })]), expect: { kind: 'strain', value: true }, todo: 'item 8: strain flag' },
  { name: 'does not raise strain for one high resting HR day',
    world: day([...base(27), { ...USUAL, rhr: 64 }]), expect: { kind: 'strain', value: false }, todo: 'item 8: strain flag' },
  { name: 'places a night owl’s peak later than an early riser’s',
    world: day(nights(28, { ...USUAL, onset: '01:30' })),
    expect: { kind: 'peak_later_than', other: day(nights(28, { ...USUAL, onset: '22:00' })), byAtLeastMin: 60 } },
  { name: 'is less confident right after a device change',
    world: day([...base(25), ...nights(3, { ...USUAL, source: 'oura' })]), expect: { kind: 'less_confident_than', other: day(base(28)) }, todo: 'item 4: source selection' },
  { name: 'treats an implausible HRV outlier as missing',
    world: day([...base(27), { ...USUAL, hrv: 240 }]), expect: { kind: 'equal_to', other: day([...base(27), { ...USUAL, hrv: null }]) }, todo: 'item 4: quality gates' },
  // Night length across the change in epoch time is pinned by the builder test; this checks day grouping on that date.
  { name: 'groups nights into the right days on the autumn clock change',
    world: day(base(28), { date: '2026-10-25' }), expect: { kind: 'equal_to', other: day(base(28)) } },
  { name: 'reads a low-energy check-in lower than a high one',
    world: day(base(28), { checkIn: { energy: 30, fatigue: 70 } }), expect: { kind: 'lower_than', other: day(base(28), { checkIn: { energy: 85, fatigue: 15 } }) } },
];
