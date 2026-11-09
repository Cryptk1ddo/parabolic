import { useEffect } from 'react';
import { View } from 'react-native';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ToastHost } from '@/components/toast';
import { paper } from '@/design/paper-tokens';

import { useOrientationPolicy } from '@/design/orientation';
import { stackAnimation } from '@/design/transitions';
import { useDeviceClock, useForegroundMark } from '@/state/clock';
import { useStore } from '@/state/store';
import { useRecordEstimateDay } from '@/state/estimate-days';
import { useStorage } from '@/storage/use-storage';
import { useCalendarSync } from '@/calendar/use-calendar-sync';
import { useHealthSync } from '@/health/use-health-sync';

// Held until saved data has loaded (see useStorage).
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: paper.color.bg, card: paper.color.bg, text: paper.color.textPrimary, border: paper.color.surfaceChip, primary: paper.color.accentCobalt },
};

/** Keeps the daily estimate record. Its own component, so the root does not re-render on every engine change. */
function RecordEstimateDay() {
  useRecordEstimateDay();
  return null;
}

export default function RootLayout() {
  useForegroundMark();
  useStorage();
  useCalendarSync();
  useHealthSync();
  useDeviceClock();
  useOrientationPolicy(false); // portrait until the Week view asks otherwise (see MainPager)
  const loading = useStore(s => s.storage === 'loading');
  useEffect(() => { if (!loading) void SplashScreen.hideAsync().catch(() => undefined); }, [loading]);
  if (loading) return <View style={{ flex: 1, backgroundColor: paper.color.bg }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: paper.color.bg }}>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <RecordEstimateDay />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: paper.color.bg } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="feed" />
          <Stack.Screen name="delegate" />
          <Stack.Screen name="holding/decision/[id]" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.9, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="holding/mission/[id]" />
          <Stack.Screen name="holding/agent/[id]" />
          <Stack.Screen name="holding/permissions/[id]" />
          <Stack.Screen name="holding/org" />
          <Stack.Screen name="holding/shipped" />
          <Stack.Screen name="delegate-brief" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.85, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="search" options={{ animation: stackAnimation.search }} />
          <Stack.Screen name="insights" options={{ presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } }} />
          <Stack.Screen name="insights-today" />
          <Stack.Screen name="insight/[metric]" />
          <Stack.Screen name="insight/estimate-check" />
          <Stack.Screen name="insight/night" />
          <Stack.Screen name="insight/links/index" />
          <Stack.Screen name="insight/links/[id]" />
          <Stack.Screen name="you" />
          <Stack.Screen name="health" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="calendars" />
          <Stack.Screen name="data" />
          <Stack.Screen name="health-connect" />
          <Stack.Screen name="objectives" />
          <Stack.Screen name="focus/[id]" options={{ presentation: 'transparentModal', animation: 'none', gestureEnabled: false, contentStyle: { backgroundColor: 'transparent' } }} />
          <Stack.Screen name="task/[id]" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="task-edit" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.9, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="weather-city" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="check-in" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.85, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="calendar-event" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="event" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.9, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="capture" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
        </Stack>
        <ToastHost />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
