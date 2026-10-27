/**
 * Design tokens. Dark is the primary visual system; a light theme is a later issue.
 * Ember is reserved for the action that moves the user forward. Sage marks positive state.
 */
import { Platform } from 'react-native';

export const color = {
  bg: '#090909',
  surface: '#141414',
  elevated: '#1C1C1E',
  raised: '#252527',
  control: '#2E2E31',
  text: '#F5F5F3',
  textSecondary: '#898989',
  textTertiary: '#5D5D5B',
  hairline: 'rgba(255,255,255,0.07)',
  hairlineStrong: 'rgba(255,255,255,0.12)',
  hairlineFocus: 'rgba(255,255,255,0.2)',
  ember: '#F08449',
  emberInk: '#1B0E06',
  emberDim: 'rgba(240,132,73,0.12)',
  emberLine: 'rgba(240,132,73,0.38)',
  sage: '#8FB59A',
  sageDim: 'rgba(143,181,154,0.13)',
  sageLine: 'rgba(143,181,154,0.35)',
  amber: '#D9B36C',
  danger: '#E2715F',
} as const;

export const projectHue: Record<string, string> = {
  studio: '#F08449',
  parabolic: '#E6DFD0',
  physical: '#8FB59A',
  polymath: '#8FA3B8',
};

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 15, xl: 20, card: 26 } as const;

export const font = {
  sans: Platform.select({ ios: 'System', default: 'sans-serif' }),
  mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' }),
} as const;

/** Minimum touch target, per platform guidelines. */
export const HIT = 44;
