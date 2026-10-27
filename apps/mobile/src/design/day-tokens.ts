/**
 * Day screen tokens, measured from the Day mockup (phone screen ≈ 402 pt wide at 1:1).
 * Replace with Figma variables once the file is connected; keep the names.
 */
export const day = {
  color: {
    bg: '#04090B',
    pill: 'rgba(7,18,22,0.86)',
    menuButton: '#16272D',
    daySelected: '#24363D',
    todayDot: '#FF7D6E',
    dayLetter: '#9FB6BE',
    dayNumber: '#F4FCFF',
    ringOn: '#3DEBB0',
    ringTrack: '#16272D',
    hourText: '#9FB6BE',
    hourLine: '#10242B',
    title: '#F4FCFF',
    icon: '#9FB6BE',
    bufferText: '#7F9AA3',
    bufferStripe: 'rgba(214,247,255,0.05)',
    now: '#FF7D6E',
    sunTop: 'rgba(165,139,255,0)',
    sunMid: '#6A5FB0',
    sun: '#FFB347',
    // Energy colours, low → high, and the asleep tint.
    energyAsleep: '#A58BFF',
    energyLow: '#FFB347',
    energyMid: '#35E6F5',
    energyHigh: '#3DEBB0',
  },
  /** Block fills, left → right gradient. Chosen by what the block asks of you. */
  block: {
    high: ['#14285C', '#1B3A7E'], // deep work, meetings: bolt
    medium: ['#0F3A46', '#14505E'],
    low: ['#13403A', '#1A564D'], // light/admin: dashed circle
    physical: ['#3A2B14', '#5A4120'], // movement: walking figure
    done: ['#0E1F1C', '#112722'],
  },
  chip: {
    inertia_end: { text: '#FFB347', border: 'rgba(255,179,71,0.32)', bg: 'rgba(48,28,0,0.62)' },
    rise: { text: '#3DEBB0', border: 'rgba(61,235,176,0.32)', bg: 'rgba(0,34,26,0.62)' },
    dip: { text: '#FF7D6E', border: 'rgba(255,125,110,0.32)', bg: 'rgba(40,12,10,0.62)' },
    wind_down: { text: '#A58BFF', border: 'rgba(165,139,255,0.3)', bg: 'rgba(24,14,48,0.62)' },
  },
  layout: {
    perMinute: 1.51, // 90.6 pt per hour (11 AM y212 → 7 PM y936)
    blockLeft: 58,
    blockRight: 11,
    blockRadius: 12,
    shortBlock: 30, // pt; shorter blocks use one compact line
    hourLabelLeft: 10,
    gutter: 22, // energy curve lives in x 0…22
    pillInset: 6,
    pillTop: 3,
    pillHeight: 52,
    menuButton: 38,
    ring: 40,
    daySelectedW: 40,
    daySelectedH: 44,
    chipHeight: 22,
    sunWidth: 32,
  },
} as const;
