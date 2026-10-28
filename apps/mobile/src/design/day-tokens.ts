/**
 * Day screen tokens, measured from the Day mockup (phone screen ≈ 402 pt wide at 1:1).
 * Replace with Figma variables once the file is connected; keep the names.
 */
export const day = {
  /** Block fills, left → right gradient. Chosen by what the block asks of you. */
  block: {
    high: ['#14285C', '#1B3A7E'], // deep work, meetings: bolt
    medium: ['#0F3A46', '#14505E'],
    low: ['#13403A', '#1A564D'], // light/admin: dashed circle
    physical: ['#3A2B14', '#5A4120'], // movement: walking figure
    done: ['#0E1F1C', '#112722'],
  },
  chip: {
    // Solid: markers sit in the gutter beside the grid, never over a block.
    inertia_end: { text: '#FFB347', border: '#FFB347', bg: '#2B1D07' },
    rise: { text: '#3DEBB0', border: '#3DEBB0', bg: '#04221A' },
    dip: { text: '#FF7D6E', border: '#FF7D6E', bg: '#2D100D' },
    wind_down: { text: '#A58BFF', border: '#A58BFF', bg: '#180E30' },
  },
  layout: {
    perMinute: 1.51, // 90.6 pt per hour (11 AM y212 → 7 PM y936)
    blockLeft: 64,
    blockRight: 11,
    blockRadius: 12,
    shortBlock: 30, // pt; shorter blocks use one compact line
    hourLabelLeft: 26,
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
