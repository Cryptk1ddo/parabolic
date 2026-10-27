/**
 * Paper tokens: the cyan-aurora visual system from the "Parabolic App" Paper file.
 * Mirrors the file's design tokens (hash 925ffe9f). Regenerate when that hash changes.
 *
 * Used by the feed card, feed background and Focus screen. `tokens.ts`, `home-tokens.ts` and
 * `day-tokens.ts` stay the source for the other screens; adopting this layer is a per-screen change.
 *
 * Conversions from Paper: `em` letter-spacing becomes points (em × font size); 8-digit hex
 * (#RRGGBBAA) is valid in React Native and is kept as written.
 */

export const paper = {
  color: {
    bg: '#000000',
    bgFade: '#0A0A0A',
    surfaceGlass: '#00000099', // cards, week strip, tiles; pair with blur
    surfaceGlassStrong: '#00000080', // avatar, action button; pair with 8 px blur
    surfaceChip: '#FFFFFF1A', // search pill, chips, page-dot tray
    surfaceSelected: '#FFFFFF33',
    surfaceBadge: '#1D1D1D',
    fabFill: '#080808',
    textPrimary: '#FFFFFF',
    textSecondary: '#FFFFFFCC',
    textTertiary: '#888888', // check contrast over the aurora
    icon: '#D9D9D9',
    grabber: '#FFFFFF99',
    homeIndicator: '#FFFFFFCC',
    dotActive: '#FFFFFFD9',
    dotInactive: '#FFFFFF33',
    accentYellow: '#FFFB00',
    accentCyan: '#00FBFF',
    // Feed and timeline additions. Event fills were estimated from a raster; prefer `day.block`
    // in day-tokens.ts where the Day screen is concerned.
    eventOutline: '#FFFFFF40',
    path: '#3DDC97',
    pathFill: '#3DDC9726',
    sheet: '#111111',
    menu: '#161616',
    scrim: '#000000A6',
    intelFill: '#00E5FF26', // "Why this, why now?" fill
    intelLine: '#00E5FF4D', // "Why this, why now?" border
    priorityFill: '#FFFB0026',
  },

  /** Aurora background stops, top-left to bottom-right (CSS 225°). Used at AD alpha with a 50 px blur. */
  aurora: {
    colors: ['#00E5FF', '#05BDD1', '#0B5995', '#08273E', '#090909'],
    locations: [0.005, 0.11, 0.25, 0.4, 0.54],
    start: { x: 1, y: 0 },
    end: { x: 0, y: 1 },
  },

  /** FAB ring and glow, 134°. */
  fab: {
    colors: ['#FFFB00', '#00FBFF'],
    locations: [0.175, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
  },

  /** Two-stop vertical gradients, top → bottom. */
  gradient: {
    eventDefault: ['#3A3A3C', '#2C2C2E'],
    eventMeal: ['#1E4B63', '#173B50'],
    eventWorkout: ['#4B5A1E', '#3E4A18'],
    eventTask: ['#245A58', '#1C4846'],
    eventFocus: ['#2F5A3E', '#25492F'],
    /** Swipe-right complete confirmation, left → right. */
    success: ['#1F8F63', '#176E4C', '#0E4430'],
  },

  space: { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxxl: 48 } as const,
  radius: { xs: 4, sm: 12, md: 16, lg: 20, xl: 30, full: 999 } as const,
  opacity: { pressed: 0.7, disabled: 0.4 },
  layout: { screen: 402, content: 370, tile: 180, fab: 48 },

  /** Sizes, line heights and weights from Paper. Font family is the platform system font. */
  type: {
    display: { fontSize: 40, lineHeight: 48, fontWeight: '700' as const, letterSpacing: -1.2 },
    headline: { fontSize: 32, lineHeight: 38, fontWeight: '700' as const, letterSpacing: -0.96 },
    title: { fontSize: 26, lineHeight: 32, fontWeight: '700' as const, letterSpacing: -0.52 },
    titleSm: { fontSize: 24, lineHeight: 30, fontWeight: '700' as const, letterSpacing: -0.48 },
    bodyLg: { fontSize: 16, lineHeight: 20, fontWeight: '500' as const, letterSpacing: -0.48 },
    label: { fontSize: 15, lineHeight: 18, fontWeight: '600' as const, letterSpacing: -0.3 },
    button: { fontSize: 14, lineHeight: 18, fontWeight: '600' as const, letterSpacing: 0 },
    caption: { fontSize: 13, lineHeight: 16, fontWeight: '500' as const, letterSpacing: 0 },
  },
} as const;
