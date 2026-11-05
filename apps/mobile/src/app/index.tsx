import { Redirect } from 'expo-router';
import { MainPager } from '@/components/main-pager';
import { useStore } from '@/state/store';

/**
 * Temporary: launch straight into the app, without the setup sequence, while it is being reworked.
 * Set back to `false` to show onboarding on first launch again. Settings → Replay setup still opens it.
 */
const SKIP_ONBOARDING = true;

export default function Index() {
  const onboarded = useStore(s => s.onboarded);
  if (!onboarded && !SKIP_ONBOARDING) return <Redirect href="/onboarding" />;
  return <MainPager />;
}
