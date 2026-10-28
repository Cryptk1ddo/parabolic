/**
 * Home screen tokens, measured from the two mockups (402 × 874 pt, iPhone 16 Pro frame).
 * Every value here was read from pixels; when the Figma file is connected these
 * should be replaced by its variables, keeping the same names.
 */
export const home = {
  color: {
    base: '#04090B',
    glowTeal: '#2A93CC', // brightest top glow, sampled #037685 near x = 320, y = 60
    glowTealMid: '#124767',
    glowBlue: '#0A2A3A', // second glow band, sampled at y ≈ 210
    glowBlueLow: '#07191F',
    text: '#F4FCFF',
    textDate: '#F4FCFF', // "20"
    textMonth: '#9FB6BE', // "October"
    textMuted: '#9FB6BE', // greeting connective words
    textLocation: '#7F9AA3',
    card: 'rgba(7,18,22,0.62)', // derived: #042337 behind → #031724 on card
    cellSelected: '#24363D', // opaque: a translucent fill picks up the teal glow; mockup is neutral #353B3F–#3F4549
    dayMuted: 'rgba(214,247,255,0.28)', // other-month days, #354149
    handle: 'rgba(214,247,255,0.6)', // #9B9EA0
    dotOn: '#F4FCFF',
    dotOff: 'rgba(214,247,255,0.28)', // #383C3F
    hairline: 'rgba(214,247,255,0.12)',
    avatar: '#0F2A31',
    avatarText: '#F4FCFF',
    gaugeOn: '#35E6F5', // sampled #00FF04 / #01FF1E
    gaugeMid: '#FFB347',
    gaugeLow: '#FF7D6E',
    gaugeOff: '#16272D',
    gaugeCore: '#10242B',
    gaugeText: '#F4FCFF',
    fab: '#F4FCFF',
    fabPlus: '#04090B',
    fabWarm: '#35E6F5', // ring and glow, top-left (#91501C at the glow edge)
    fabCool: '#3DEBB0', // ring and glow, bottom-right (#3B8472 below the button)
  },
  /** Aurora by time of day (Paper "Home v2 / Colour system"): [bright, mid, deep, low]. */
  aurora: {
    morning: ['#2A93CC', '#124767', '#0A2A3A', '#07191F'],
    afternoon: ['#22A5A2', '#124F5E', '#0A2F36', '#07191F'],
    evening: ['#4A58D0', '#1E2260', '#10143A', '#0A0B24'],
    dusk: ['#C46E4A', '#4A2A2C', '#2A1618', '#130A0B'],
  },
  /** Distances in points from the mockup frame. */
  layout: {
    sideInset: 17, // card, greeting
    gauge: 46, // outer diameter; x 14 → 59
    gaugeLeft: 14,
    gaugeToDate: 8, // gauge right edge 59 → "20" at 68 (minus glyph bearing)
    avatar: 40, // x 345 → 385, y 66 → 106
    headerToCard: 7, // header bottom 107 → card top 114
    cardRadius: 26,
    cardPadV: 2,
    row: 60, // week row pitch; 5 rows + 4 = 304 (y 114 → 417)
    cellW: 46,
    cellH: 56,
    cellRadius: 16,
    cardToHandle: 3, // 417 → 422 (render-calibrated)
    handleW: 79,
    handleH: 4,
    handleToDots: 13, // 425 → 438
    dot: 12,
    dotGap: 4,
    dotsToWeather: 30, // 450 → 483 (render-calibrated)
    weatherIcon: 35,
    weatherToGreeting: 27, // icon bottom 518 → greeting cap top ≈ 545
    fab: 52, // gradient circle; the panel it opens into grows from it (Paper: Round 4)
    fabRight: 25,
    fabBottom: 50, // from the screen's bottom edge
  },
  type: {
    date: { fontSize: 48, fontWeight: '800' as const, letterSpacing: -1.84 }, // cap height 28
    month: { fontSize: 22, fontWeight: '400' as const, letterSpacing: -0.22 }, // cap height 17
    weekday: { fontSize: 11, lineHeight: 14, fontWeight: '700' as const, letterSpacing: 0.88 },
    dayNumber: { fontSize: 17, lineHeight: 20, letterSpacing: -0.17 },
    temperature: { fontSize: 30, fontWeight: '700' as const, letterSpacing: -0.5 },
    location: { fontSize: 15, fontWeight: '400' as const },
    greeting: { fontSize: 30, lineHeight: 36, fontWeight: '400' as const, letterSpacing: -0.9 }, // cap 21, pitch 39
    gauge: { fontSize: 13, fontWeight: '700' as const },
    avatar: { fontSize: 20, fontWeight: '700' as const },
  },
} as const;
