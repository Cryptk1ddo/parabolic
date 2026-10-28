import { useLocalSearchParams } from 'expo-router';
import { ActivityDetail } from '@/components/insights/activity-detail';
import { HealthDetail } from '@/components/insights/health-detail';

/** A detail page for one Insights row. The health readings and the activity rows have different shapes, so they live apart. */
export default function InsightDetail() {
  const { metric, day } = useLocalSearchParams<{ metric: string; day?: string }>();
  if (metric === 'tasks' || metric === 'suggestions' || metric === 'estimate') return <ActivityDetail metric={metric} day={day != null ? Number(day) : undefined} />;
  return <HealthDetail metric={metric ?? ''} />;
}
