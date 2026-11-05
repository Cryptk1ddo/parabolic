import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { InsightsSheet } from '@/components/insights-sheet';

/** Insights, opened from the readiness ring. `x` and `y` are where the ring was, in window points. */
export default function InsightsRoute() {
  const insets = useSafeAreaInsets();
  const { x, y } = useLocalSearchParams<{ x?: string; y?: string }>();
  const nx = Number(x);
  const ny = Number(y);
  return <InsightsSheet origin={{ x: Number.isFinite(nx) ? nx : 37, y: Number.isFinite(ny) ? ny : insets.top + 60 }} />;
}
