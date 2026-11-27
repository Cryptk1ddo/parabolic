import type { Recommendation, RecommendationKind } from '@parabolic/shared';

export type TaskRecommendation = Recommendation & { kind: Exclude<RecommendationKind, 'calibrate'> };

export const isTaskRecommendation = (rec: Recommendation): rec is TaskRecommendation => rec.kind !== 'calibrate';
