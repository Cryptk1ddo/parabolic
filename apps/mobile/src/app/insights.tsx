import { Redirect } from 'expo-router';

/** Insights is the left page of the main pager now; old links land on it. */
export default function InsightsRedirect() {
  return <Redirect href="/" />;
}
