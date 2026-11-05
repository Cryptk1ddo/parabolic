/**
 * Home screen tokens, measured from the two mockups (402 × 874 pt, iPhone 16 Pro frame).
 * Every value here was read from pixels; when the Figma file is connected these
 * should be replaced by its variables, keeping the same names.
 */
export const home = {
  /** Aurora by time of day (the approved skies in docs/product/backlog.md; PAR-083 blends them): [bright, mid, deep, low]. */
  aurora: {
    morning: ['#9ADBFF', '#2E8CF0', '#0B3F9E', '#041A45'],
    afternoon: ['#38A8FF', '#0B62E8', '#073A9C', '#031540'],
    evening: ['#4F7DF0', '#1A3FB0', '#0B1F6E', '#040C30'],
    dusk: ['#C46E4A', '#4A2A2C', '#2A1618', '#130A0B'],
  },
  /** Distances in points from the mockup frame. */
  layout: {
    sideInset: 17, // card, greeting
    gauge: 46, // outer diameter; x 14 → 59
    gaugeLeft: 14,
    gaugeToDate: 8, // gauge right edge 59 → "20" at 68 (minus glyph bearing)
    avatar: 40, // x 345 → 385, y 66 → 106
    headerToCard: 18, // header bottom → week card top (Paper: "Round 6d / Home · wordmark")
    cardRadius: 26,
    cardPadV: 10, // week card 84 tall: 10 + 64 + 10
    row: 64, // week row pitch
    cellW: 46,
    cellH: 64,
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
