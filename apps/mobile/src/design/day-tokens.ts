/**
 * Day screen tokens, measured from the Day mockup (phone screen ≈ 402 pt wide at 1:1).
 * Replace with Figma variables once the file is connected; keep the names.
 */
export const day = {
  color: {
    bg: '#1A1A1A',
    pill: 'rgba(33,33,33,0.86)', // #212121
    menuButton: '#363636',
    daySelected: '#3A3A3A',
    todayDot: '#F33B3D',
    dayLetter: '#D9D3D2',
    dayNumber: '#F5F2F1',
    ringOn: '#32F28F',
    ringTrack: '#2E2E2E',
    hourText: '#CACACA',
    hourLine: '#272727',
    title: '#FEFFF8',
    icon: '#C0C4B5',
    bufferText: '#696969',
    bufferStripe: 'rgba(255,255,255,0.045)',
    now: '#DB423D',
    sunTop: 'rgba(199,122,146,0)',
    sunMid: '#916252',
    sun: '#D19557',
    // Energy colours, low → high, and the asleep tint.
    energyAsleep: '#C77A92',
    energyLow: '#E39B4F',
    energyMid: '#D9C35A',
    energyHigh: '#3FE08E',
  },
  /** Block fills, left → right gradient. Chosen by what the block asks of you. */
  block: {
    high: ['#183A29', '#1B5236'], // deep work, meetings: bolt
    medium: ['#1C3A31', '#22493D'],
    low: ['#29463F', '#2E524B'], // light/admin: dashed circle
    physical: ['#2F341F', '#464D2A'], // movement: walking figure
    done: ['#1C2A22', '#1F3027'],
  },
  chip: {
    inertia_end: { text: '#D49A5E', border: 'rgba(212,154,94,0.32)', bg: 'rgba(49,21,0,0.62)' },
    rise: { text: '#30EF92', border: 'rgba(48,239,146,0.32)', bg: 'rgba(0,30,0,0.62)' },
    dip: { text: '#DCB149', border: 'rgba(220,177,73,0.32)', bg: 'rgba(39,14,0,0.62)' },
    wind_down: { text: '#D98AA5', border: 'rgba(217,138,165,0.3)', bg: 'rgba(40,10,22,0.62)' },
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
