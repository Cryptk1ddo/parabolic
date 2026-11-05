import type { RefObject } from 'react';
import type { HostInstance } from 'react-native';

/**
 * The view behind the main pager that Android blurs from (expo-blur's `blurTarget`). Shared so screens pushed over
 * the pager, such as Insights, can blur what is behind them too; iOS blurs without it.
 */
export const mainBlurTarget: RefObject<HostInstance | null> = { current: null };
