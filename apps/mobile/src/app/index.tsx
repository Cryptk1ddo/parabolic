import { Redirect } from 'expo-router';
import { MainPager } from '@/components/main-pager';
import { useStore } from '@/state/store';

export default function Index() {
  const onboarded = useStore(s => s.onboarded);
  if (!onboarded) return <Redirect href="/onboarding" />;
  return <MainPager />;
}
