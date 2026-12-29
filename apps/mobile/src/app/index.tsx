import { Redirect } from 'expo-router';
import { MainPager } from '@/components/main-pager';
import { needsSetup } from '@/state/onboarding';
import { useStore } from '@/state/store';

export default function Index() {
  // The root layout mounts no route until the saved data has loaded, so neither screen flashes first.
  const setup = useStore(needsSetup);
  return setup ? <Redirect href="/onboarding" /> : <MainPager />;
}
