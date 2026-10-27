import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ToastHost } from '@/components/toast';
import { paper } from '@/design/paper-tokens';
import { color } from '@/design/tokens';
import { stackAnimation } from '@/design/transitions';
import { useDeviceClock } from '@/state/clock';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.bg, card: color.bg, text: color.text, border: color.hairline, primary: color.ember },
};

export default function RootLayout() {
  useDeviceClock();
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: color.bg }}>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="feed" options={{ animation: stackAnimation.feed }} />
          <Stack.Screen name="search" options={{ animation: stackAnimation.search }} />
          <Stack.Screen name="insights" options={{ animation: stackAnimation.insights }} />
          <Stack.Screen name="insights-today" />
          <Stack.Screen name="you" options={{ animation: stackAnimation.you }} />
          <Stack.Screen name="health" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="objectives" />
          <Stack.Screen name="focus/[id]" options={{ presentation: 'fullScreenModal', animation: stackAnimation.focus, gestureEnabled: false }} />
          <Stack.Screen name="task/[id]" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
          <Stack.Screen name="capture" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, sheetCornerRadius: 30, contentStyle: { backgroundColor: paper.color.sheet } }} />
        </Stack>
        <ToastHost />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
