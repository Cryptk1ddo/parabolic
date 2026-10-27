/**
 * Design tokens. Dark is the primary visual system; a light theme is a later issue.
 * Colours come from the Paper system (paper-tokens.ts); the names stay so older screens keep working.
 */
import { Platform } from 'react-native';
import { paper } from './paper-tokens';

export const color = {
  bg: paper.color.bg,
  surface: paper.color.surfaceGlass,
  elevated: paper.color.menu,
  raised: '#142329',
  control: '#1B2D33',
  text: paper.color.textPrimary,
  textSecondary: paper.color.textSecondary,
  textTertiary: paper.color.textTertiary,
  hairline: paper.color.surfaceChip,
  hairlineStrong: paper.color.surfaceChip,
  hairlineFocus: paper.color.surfaceSelected,
  // "ember" and "sage" are kept as names; in the Paper system they are the cyan accent and the green.
  ember: paper.color.accentCyan,
  emberInk: paper.color.bg,
  emberDim: paper.color.intelFill,
  emberLine: paper.color.intelLine,
  sage: paper.color.path,
  sageDim: paper.color.pathFill,
  sageLine: '#3DEBB066',
  amber: paper.color.accentYellow,
  danger: paper.color.danger,
} as const;

export const projectHue: Record<string, string> = {
  studio: '#35E6F5',
  parabolic: '#F4FCFF',
  physical: '#3DEBB0',
  polymath: '#7C9CFF',
};

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radius = { sm: 12, md: 16, lg: 20, xl: 30, card: 30 } as const;

export const font = {
  sans: Platform.select({ ios: 'System', default: 'sans-serif' }),
  mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' }),
} as const;

/** Minimum touch target, per platform guidelines. */
export const HIT = 44;
