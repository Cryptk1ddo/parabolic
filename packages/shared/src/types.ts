/**
 * Domain model shared by every package and app.
 * Mirrors the MVP schema in docs/architecture/data-model.md.
 * All instants are epoch milliseconds (UTC). Wall-clock values carry a zone.
 */

export type Id = string;
/** Epoch milliseconds, UTC. */
export type Instant = number;

export type Demand = 'low' | 'medium' | 'high';
export type WorkKind = 'deep' | 'creative' | 'admin' | 'comms' | 'physical' | 'learning';
export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'archived';

export interface TaskStep {
  id: Id;
  text: string;
  done: boolean;
}

/** How a task repeats. `week` repeats on `weekday` (0 = Sunday); `weekday` means Monday to Friday. */
export interface Repeat {
  every: 'day' | 'weekday' | 'week';
  weekday?: number;
}

export interface TaskVerification { method: 'criterion' | 'session'; at: Instant; criterion?: string; sessionId?: Id }

export interface Task {
  id: Id;
  title: string;
  description?: string;
  projectId: Id;
  /** Strategic importance, 0-100. */
  importance: number;
  /** Urgency independent of the deadline, 0-100. */
  urgency: number;
  /** Current estimate in minutes; learning may adjust it. */
  estimateMin: number;
  /** The user's original estimate, kept so learning never compounds on itself. */
  baseEstimateMin: number;
  demand: Demand;
  kind: WorkKind;
  deadline?: Instant;
  dependsOn: Id[];
  status: TaskStatus;
  firstStep?: string;
  /** Plain-language link to the project goal. */
  contribution?: string;
  milestoneId?: Id;
  /** Something the person can check to confirm the task is finished. */
  doneWhen?: string;
  /** The plan proposal that created this task, if any. */
  proposalId?: Id;
  /** How completion was confirmed. */
  verification?: TaskVerification;
  steps: TaskStep[];
  skipCount: number;
  snoozedUntil?: Instant;
  /** Comes back after it is done: the next occurrence is a new task, hidden until its day. */
  repeat?: Repeat;
  /** A user-approved start time. Only set through an approved recommendation or a direct user edit. */
  scheduledAt?: Instant;
  /** What the user said remains after a partial session. */
  remaining?: string;
  createdAt: Instant;
  updatedAt: Instant;
  completedAt?: Instant;
}

export type EventSource = 'device_calendar' | 'parabolic';
export type EventKind = 'meeting' | 'personal' | 'training' | 'other';

/** A commitment Parabolic must never move or overlap. */
export interface FixedEvent {
  id: Id;
  title: string;
  detail?: string;
  start: Instant;
  end: Instant;
  source: EventSource;
  calendarId?: Id;
  kind: EventKind;
  allDay?: boolean;
}

export interface Project {
  id: Id;
  name: string;
  goal: string;
}

export type HealthMetric =
  | 'sleep_duration' | 'sleep_consistency' | 'hrv_rmssd' | 'resting_hr' | 'steps'
  | 'respiratory_rate' | 'skin_temp_delta' | 'sleep_hr_min' | 'sleep_hr_nadir_at';
export type HealthUnit = 'min' | 'pct' | 'ms' | 'bpm' | 'count' | 'brpm' | 'degC' | 'frac';

export const METRIC_UNIT: Record<HealthMetric, HealthUnit> = {
  sleep_duration: 'min',
  sleep_consistency: 'pct',
  hrv_rmssd: 'ms',
  resting_hr: 'bpm',
  steps: 'count',
  respiratory_rate: 'brpm',
  skin_temp_delta: 'degC',
  sleep_hr_min: 'bpm',
  sleep_hr_nadir_at: 'frac',
};

/** Minutes per sleep stage for one night. Kept for later analysis; not scored. */
export interface SleepStageMinutes { deep: number; rem: number; light: number; awake: number }

/** One observation. Source and unit are mandatory so incompatible or duplicate data is never silently merged. */
export interface HealthSample {
  id: Id;
  metric: HealthMetric;
  value: number;
  unit: HealthUnit;
  /** e.g. "health_connect:com.ouraring.oura", "healthkit:com.whoop", "manual", "demo". */
  source: string;
  start: Instant;
  end: Instant;
  quality?: 'high' | 'medium' | 'low';
  /** Sleep sessions only, when the source records stages. */
  stages?: SleepStageMinutes;
  /** Sleep sessions only, when the source records stages: how many sleep cycles the night held. An estimate. */
  cycles?: number;
}

export type SleepStage = 'awake' | 'light' | 'deep' | 'rem';
export interface SleepSegment { start: Instant; end: Instant; stage: SleepStage }
/**
 * One night in order: its phases and five-minute heart rate means. Read live for the night screen and held in that
 * screen's memory only. Never stored, logged, sent or put on a `HealthSample` (rule 7).
 */
export interface NightDetail { start: Instant; end: Instant; segments: SleepSegment[]; heartRate: { at: Instant; bpm: number }[] }
export type NightRead = { status: 'ok'; detail: NightDetail } | { status: 'unavailable' };

/**
 * What the app estimated on one day, kept so a later screen can compare it with how the day went.
 * A derived number, never a health reading. Stored on the phone, included in export and delete.
 */
export interface EstimateDay {
  /** The local date when recorded, 'YYYY-MM-DD'. One record per date. */
  id: Id;
  /** The local date when recorded, 'YYYY-MM-DD'. Compared as a date, so a later change of time zone cannot move a day. */
  date: string;
  /** Start of that local day in the zone it was recorded in. */
  day: Instant;
  /** Readiness when the engine first ran that day. */
  readiness: number;
  /** The capacity model's value at 10:00 local that day, so every day is compared at the same hour. */
  estimateAt10: number;
  /** Tasks in the day plan when the record was made. */
  plannedCount: number;
}

export interface SubjectiveReport {
  id: Id;
  recordedAt: Instant;
  /** 0-100, higher is more energy. */
  energy?: number;
  /** 0-100, higher is more tired. */
  fatigue?: number;
  focus?: number;
  mood?: number;
  notes?: string;
}

export type SessionOutcome = 'done' | 'partial' | 'none';
export type EstimateFeel = 'shorter' | 'accurate' | 'longer';

export interface FocusSession {
  id: Id;
  taskId: Id;
  startedAt: Instant;
  endedAt: Instant;
  plannedMin: number;
  activeMin: number;
  interruptions: number;
  outcome: SessionOutcome;
  focusRating?: 1 | 2 | 3 | 4 | 5;
  estimateFeel?: EstimateFeel;
  remaining?: string;
  capacityAtStart?: number;
  /** The task's start time when the session began, if the person had set or approved one (`Task.scheduledAt`). */
  plannedStart?: Instant;
}

export type RecommendationKind = 'start_now' | 'move' | 'defer_to_tomorrow' | 'calibrate';

/** Learned weights: research points scale around 1, hypothesis features start at 0. */
export interface CalibrationWeights {
  research: Record<string, number>;
  hypothesis: Record<string, number>;
}

/** What a calibration recommendation would change, with the evidence for it. */
export interface CalibrationChange {
  previous: CalibrationWeights;
  proposed: CalibrationWeights;
  brier: { current: number; proposed: number };
  sessions: number;
  checkIns: number;
}
export type Decision = 'approved' | 'dismissed' | 'undone';
export type Confidence = 'low' | 'medium' | 'high';

export interface ScoreFactor {
  key: string;
  label: string;
  /** Normalised input, 0-1. */
  value: number;
  weight: number;
  points: number;
}

/** Every suggestion the engine makes is a record: what, why, from which inputs, and what the user decided. */
export interface Recommendation {
  id: Id;
  createdAt: Instant;
  kind: RecommendationKind;
  taskId: Id;
  proposedStart?: Instant;
  proposedEnd?: Instant;
  /** The task's scheduledAt before this recommendation, so it can be undone exactly. */
  previousStart?: Instant | null;
  reason: string;
  score?: number;
  factors: ScoreFactor[];
  confidence: Confidence;
  inputs: {
    capacity: number;
    capacityConfidence: Confidence;
    windowMin: number;
    missingSignals: string[];
  };
  /** Present only when `kind` is 'calibrate'. */
  calibration?: CalibrationChange;
  decision?: Decision;
  decidedAt?: Instant;
}

export interface EngineSettings {
  timeZone: string;
  /** Minutes after local midnight. */
  workdayStart: number;
  workdayEnd: number;
  /** Opt-in: let health signals lower the recommended workload. Off means self-report and calendar only. */
  adaptToHealth: boolean;
  /** Ignore openings shorter than this. */
  minWindowMin: number;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  timeZone: 'Europe/Rome',
  workdayStart: 8 * 60 + 30,
  workdayEnd: 22 * 60,
  adaptToHealth: true,
  minWindowMin: 10,
};

export interface Consent {
  permission: string;
  purpose: string;
  version: string;
  grantedAt: Instant;
  revokedAt?: Instant;
}

/* ---------- Goals and plan proposals (agent layer) ---------- */

/** A goal the person states. The UI says "Goal". `importance` has the same 0-100 meaning as `Task.importance`. */
export interface Milestone {
  id: Id;
  projectId: Id;
  title: string;
  doneWhen: string;
  deadline?: Instant;
  importance: number;
  status: 'open' | 'achieved' | 'dropped';
  createdAt: Instant;
  achievedAt?: Instant;
}

export type ProviderId = 'anthropic' | 'openai_compatible' | 'scripted';
export interface ModelUsage { inputTokens: number; outputTokens: number }

/** One task as a model proposed it. `key` is local to the draft; `dependsOn` lists keys of earlier tasks. */
export interface DraftTask {
  key: string;
  title: string;
  kind: WorkKind;
  demand: Demand;
  estimateMin: number;
  dependsOn: string[];
  firstStep: string;
  doneWhen: string;
  /** How the task moves the goal; becomes `Task.contribution`. */
  reason: string;
}
export interface PlanDraft { summary: string; tasks: DraftTask[]; questions: string[] }

/** A draft awaiting the person's decision. Nothing in the plan changes until it is approved. */
export interface PlanProposal {
  id: Id;
  milestoneId: Id;
  createdAt: Instant;
  source: { provider: ProviderId; model: string };
  draft: PlanDraft;
  decision?: 'approved' | 'declined';
  decidedAt?: Instant;
  /** Filled on approval. */
  taskIds: Id[];
}

export type RunFailure = 'offline' | 'timeout' | 'auth' | 'rate_limited' | 'server' | 'bad_request' | 'cancelled' | 'refused' | 'invalid';

/** The audit log. Events hold ids, counts and field names, never goal text, replies or errors. */
export type AgentEvent = { id: Id; at: Instant; runId: Id } & (
  | { type: 'run.started'; milestoneId: Id; provider: ProviderId; model: string; fields: string[] }
  | { type: 'run.reply'; valid: boolean; usage: ModelUsage; costUsd: number; errorCount: number }
  | { type: 'run.failed'; kind: RunFailure }
  | { type: 'plan.proposed'; proposalId: Id; taskCount: number }
  | { type: 'plan.decided'; proposalId: Id; decision: 'approved' | 'declined' | 'undone' }
  | { type: 'task.verified'; taskId: Id; method: 'criterion' | 'session' }
  | { type: 'milestone.achieved'; milestoneId: Id }
);
