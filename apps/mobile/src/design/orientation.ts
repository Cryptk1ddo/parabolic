import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

/**
 * The app is portrait everywhere except the Timeline's Week view, which turns wide when the phone does.
 * Call with `true` only where landscape has a designed layout; everywhere else it re-locks to portrait.
 */
export function useOrientationPolicy(allowLandscape: boolean) {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    ScreenOrientation.lockAsync(allowLandscape ? ScreenOrientation.OrientationLock.DEFAULT : ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);
  }, [allowLandscape]);
}
