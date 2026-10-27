/**
 * Home screen tokens, measured from the two mockups (402 × 874 pt, iPhone 16 Pro frame).
 * Every value here was read from pixels; when the Figma file is connected these
 * should be replaced by its variables, keeping the same names.
 */
export const home = {
  color: {
    base: '#070707',
    glowTeal: '#04717F', // brightest top glow, sampled #037685 near x = 320, y = 60
    glowTealMid: '#035D6C',
    glowBlue: '#083656', // second glow band, sampled at y ≈ 210
    glowBlueLow: '#07243B',
    text: '#FFFFFF',
    textDate: '#EEEEEE', // "20"
    textMonth: '#CDE0E5', // "October"
    textMuted: '#666666', // greeting connective words
    textLocation: '#888888',
    card: 'rgba(0,0,0,0.35)', // derived: #042337 behind → #031724 on card
    cellSelected: '#383E42', // opaque: a translucent fill picks up the teal glow; mockup is neutral #353B3F–#3F4549
    dayMuted: 'rgba(255,255,255,0.2)', // other-month days, #354149
    handle: 'rgba(255,255,255,0.6)', // #9B9EA0
    dotOn: '#DADADA',
    dotOff: 'rgba(255,255,255,0.2)', // #383C3F
    avatar: '#003137',
    avatarText: '#E5EAEB',
    gaugeOn: '#0BFF1E', // sampled #00FF04 / #01FF1E
    gaugeMid: '#FFC21A',
    gaugeLow: '#FF6B1A',
    gaugeOff: '#1D1D1D',
    gaugeCore: '#1D1D1D',
    gaugeText: '#E5E5E5',
    fab: '#080808',
    fabPlus: '#D9D9D9',
    fabWarm: '#E0701E', // ring and glow, top-left (#91501C at the glow edge)
    fabCool: '#3FB59A', // ring and glow, bottom-right (#3B8472 below the button)
  },
  /** Distances in points from the mockup frame. */
  layout: {
    sideInset: 17, // card, greeting
    gauge: 46, // outer diameter; x 14 → 59
    gaugeLeft: 14,
    gaugeToDate: 8, // gauge right edge 59 → "20" at 68 (minus glyph bearing)
    avatar: 40, // x 345 → 385, y 66 → 106
    headerToCard: 7, // header bottom 107 → card top 114
    cardRadius: 14,
    cardPadV: 2,
    row: 60, // week row pitch; 5 rows + 4 = 304 (y 114 → 417)
    cellW: 43,
    cellH: 56,
    cellRadius: 9,
    cardToHandle: 3, // 417 → 422 (render-calibrated)
    handleW: 79,
    handleH: 4,
    handleToDots: 13, // 425 → 438
    dot: 12,
    dotGap: 4,
    dotsToWeather: 30, // 450 → 483 (render-calibrated)
    weatherIcon: 35,
    weatherToGreeting: 27, // icon bottom 518 → greeting cap top ≈ 545
    fab: 48,
    fabRight: 36, // 402 − 366
    fabBottom: 24, // above the home-indicator inset
  },
  type: {
    date: { fontSize: 38, fontWeight: '700' as const, letterSpacing: -0.6 }, // cap height 28
    month: { fontSize: 24, fontWeight: '700' as const, letterSpacing: -0.3 }, // cap height 17
    weekday: { fontSize: 14, lineHeight: 17 },
    dayNumber: { fontSize: 15, lineHeight: 18 },
    temperature: { fontSize: 30, fontWeight: '700' as const, letterSpacing: -0.5 },
    location: { fontSize: 15, fontWeight: '500' as const },
    greeting: { fontSize: 30, lineHeight: 38, fontWeight: '700' as const, letterSpacing: -0.6 }, // cap 21, pitch 39
    gauge: { fontSize: 13, fontWeight: '600' as const },
    avatar: { fontSize: 19, fontWeight: '700' as const },
  },
} as const;
