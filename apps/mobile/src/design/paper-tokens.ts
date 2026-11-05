/**
 * Paper tokens: the Home v2 system (tinted ink, cyan/aqua/indigo/violet/amber, three weights 400/700/800) from the "Parabolic App" Paper file.
 * Mirrors the file's design tokens (hash e69fedc6). Regenerate when that hash changes.
 *
 * Used by the feed card, feed background and Focus screen. `tokens.ts`, `home-tokens.ts` and
 * `day-tokens.ts` stay the source for the other screens; adopting this layer is a per-screen change.
 *
 * Conversions from Paper: `em` letter-spacing becomes points (em × font size); 8-digit hex
 * (#RRGGBBAA) is valid in React Native and is kept as written.
 */

export const paper = {
  color: {
    bg: '#04090B',
    bgFade: '#071418',
    surfaceGlass: '#0712169E', // cards, week strip, tiles; pair with blur
    surfaceGlassStrong: '#07121680', // avatar, action button; pair with 8 px blur
    surfaceChip: '#D6F7FF1A', // search pill, chips, page-dot tray
    surfaceSelected: '#D6F7FF29',
    surfaceBadge: '#10242B',
    surfaceSolid: '#18262B', // opaque control surface: search and dots pill, sheet close, search field, toast
    fabFill: '#F4FCFF',
    textPrimary: '#F4FCFF',
    textSecondary: '#9FB6BE',
    textTertiary: '#7F9AA3', // check contrast over the aurora
    icon: '#C9DEE4',
    grabber: '#D6F7FF99',
    homeIndicator: '#F4FCFFCC',
    dotActive: '#F4FCFFD9',
    dotInactive: '#D6F7FF33',
    accentYellow: '#FFB347', // amber: needs you,
    accentCyan: '#35E6F5',
    accentIndigo: '#7C9CFF', // insight, meetings, deep work
    accentViolet: '#A58BFF', // evening, wind down
    danger: '#FF7D6E',
    // Feed and timeline additions. Event fills were estimated from a raster; prefer `day.block`
    // in day-tokens.ts where the Day screen is concerned.
    eventOutline: '#D6F7FF40',
    path: '#3DEBB0',
    pathFill: '#3DEBB026',
    sheet: '#0A1519',
    menu: '#0F1D22',
    scrim: '#000000A6',
    scrimSoft: '#00000052', // behind the FAB menu
    shadow: '#000000',
    intelFill: '#35E6F526', // "Why this, why now?" fill
    intelLine: '#35E6F54D', // "Why this, why now?" border
    priorityFill: '#FFB34726',
    // Activity feed tiles, by kind (Home v2).
    tileMoved: '#1E2A52',
    tileNeeds: '#3A2A12',
    tileAdded: '#0F3A40',
    // Merged in from the old home and day token sets.
    raised: '#142329',
    control: '#1B2D33',
    sageLine: '#3DEBB066',
    glowTeal: '#2A93CC',
    glowTealMid: '#124767',
    glowBlue: '#0A2A3A',
    glowBlueLow: '#07191F',
    card: 'rgba(7,18,22,0.62)',
    cellSelected: '#24363D',
    dayMuted: 'rgba(214,247,255,0.28)',
    handle: 'rgba(214,247,255,0.6)',
    hairline: 'rgba(214,247,255,0.12)',
    avatar: '#0F2A31',
    gaugeOff: '#16272D',
    pill: 'rgba(7,18,22,0.86)',
    bufferStripe: 'rgba(214,247,255,0.05)',
    sunTop: 'rgba(165,139,255,0)',
    sunMid: '#6A5FB0',
    // Profile area: a soft fill behind each accent's icon tile.
    indigoFill: '#7C9CFF26',
    violetFill: '#A58BFF26',
    dangerFill: '#FF7D6E1F',
  },

  /** Aurora background stops, top-left to bottom-right (CSS 225°). Used at AD alpha with a 50 px blur. */
  aurora: {
    colors: ['#35E6F5', '#2A93CC', '#124767', '#07191F', '#04090B'],
    locations: [0.005, 0.13, 0.3, 0.48, 0.66],
    start: { x: 1, y: 0 },
    end: { x: 0, y: 1 },
  },

  /** FAB ring and glow, 134°. */
  fab: {
    colors: ['#35E6F5', '#3DEBB0'],
    locations: [0.175, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
  },

  /** Two-stop vertical gradients, top → bottom. */
  gradient: {
    eventDefault: ['#1B2D33', '#14242A'],
    eventMeal: ['#14405A', '#103348'],
    eventWorkout: ['#4A3716', '#3A2B12'],
    eventTask: ['#16524F', '#113F3D'],
    eventFocus: ['#16543E', '#104132'],
    /** Swipe-right complete confirmation, left → right. */
    success: ['#1FA77B', '#17805D', '#0E4A38'],
  },

  space: { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxxl: 48 } as const,
  radius: { xs: 4, sm: 12, md: 16, lg: 20, xl: 30, full: 999 } as const,
  opacity: { pressed: 0.7, disabled: 0.4 },
  layout: { screen: 402, content: 370, tile: 180, fab: 48 },

  /** Sizes, line heights and weights from Paper. Font family is the platform system font. */
  type: {
    display: { fontSize: 48, lineHeight: 52, fontWeight: '800' as const, letterSpacing: -1.92 },
    headline: { fontSize: 30, lineHeight: 36, fontWeight: '700' as const, letterSpacing: -0.9 },
    title: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const, letterSpacing: -0.44 },
    titleSm: { fontSize: 17, lineHeight: 24, fontWeight: '700' as const, letterSpacing: -0.18 },
    bodyLg: { fontSize: 15, lineHeight: 22, fontWeight: '400' as const, letterSpacing: 0 },
    label: { fontSize: 13, lineHeight: 16, fontWeight: '700' as const, letterSpacing: 0 },
    button: { fontSize: 15, lineHeight: 18, fontWeight: '700' as const, letterSpacing: 0.84 },
    caption: { fontSize: 13, lineHeight: 16, fontWeight: '400' as const, letterSpacing: 0 },
    eyebrow: { fontSize: 11, lineHeight: 14, fontWeight: '700' as const, letterSpacing: 1.32 },
  },
} as const;

/**
 * The only font sizes and corner radii screens may use (a test enforces it). Marks under 7 pt, circles
 * and pills (`999`) are exempt from the radius scale; 72 is for the one hero numeral.
 */
export const scale = {
  fontSize: [11, 13, 15, 17, 20, 22, 30, 36, 48, 72],
  radius: [8, 12, 16, 20, 30, 999],
} as const;
