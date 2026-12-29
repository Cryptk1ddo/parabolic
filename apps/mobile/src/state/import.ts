/**
 * Reads an export back (PAR-165). Pure: text in, the data to restore or one sentence saying what is wrong.
 * An import replaces everything, so a file is taken whole or not at all. Health readings and consents are never
 * taken from it, and only known settings are. Links that point at nothing are kept: the app already shows them.
 */
import type { WorkKind } from '@parabolic/shared';
import { roundCoord, type Place } from '../weather/types';
import { EXPORT_FORMAT, EXPORT_VERSION } from './export';
import type { Kept } from './persistence';

export type ImportData = Pick<Kept, 'tasks' | 'sessions' | 'reports' | 'recommendations' | 'projects' | 'events' | 'estimateDays' | 'milestones' | 'planProposals' | 'agentEvents' | 'settings' | 'bias' | 'lateAccepted' | 'name'> & { weatherPlace: Place | null };

export type ImportResult =
  | { ok: true; data: ImportData; exportedAt: string; incomplete: boolean }
  | { ok: false; problem: string };

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

const NOT_EXPORT = 'This file isn’t a Parabolic export.';
const NEWER = 'This export was made by a newer version of Parabolic.';
export const TOO_LARGE = 'This file is too large to import. Nothing was changed.';
const MISSING = 'Part of this file is missing. Nothing was changed.';
const DUPLICATE = 'Two records in this file have the same id. Nothing was changed.';
const SETTINGS = 'The settings in this file can’t be read. Nothing was changed.';

type Check = (v: unknown) => boolean;
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str: Check = v => typeof v === 'string';
const num: Check = v => typeof v === 'number' && Number.isFinite(v);
const bool: Check = v => typeof v === 'boolean';
/** A time a `Date` can hold; anything further out throws when it is formatted. */
const time: Check = v => num(v) && Math.abs(v as number) <= 8.64e15;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const id: Check = v => typeof v === 'string' && v !== '' && !RESERVED.has(v);
const oneOf = (...all: (string | number)[]): Check => v => all.includes(v as string);
const list = (item: Check): Check => v => Array.isArray(v) && v.every(item);
const opt = (c: Check): Check => v => v === undefined || c(v);
const orNull = (c: Check): Check => v => v === null || c(v);
const shape = (fields: Record<string, Check>): Check => v => isObj(v) && Object.entries(fields).every(([k, c]) => c(v[k]));
const numbers: Check = v => isObj(v) && Object.values(v).every(num);

const KINDS: WorkKind[] = ['deep', 'creative', 'admin', 'comms', 'physical', 'learning'];
const kind = oneOf(...KINDS);
const demand = oneOf('low', 'medium', 'high');
const confidence = oneOf('low', 'medium', 'high');
const provider = oneOf('anthropic', 'openai_compatible', 'scripted');

const task = shape({
  id, title: str, description: opt(str), projectId: str, importance: num, urgency: num, estimateMin: num, baseEstimateMin: num, demand, kind,
  deadline: opt(time), dependsOn: list(str), status: oneOf('todo', 'in_progress', 'done', 'archived'), firstStep: opt(str), contribution: opt(str),
  milestoneId: opt(str), doneWhen: opt(str), proposalId: opt(str),
  verification: opt(shape({ method: oneOf('criterion', 'session'), at: time, criterion: opt(str), sessionId: opt(str) })),
  steps: list(shape({ id: str, text: str, done: bool })), skipCount: num, snoozedUntil: opt(time),
  repeat: opt(shape({ every: oneOf('day', 'weekday', 'week'), weekday: opt(num) })),
  scheduledAt: opt(time), remaining: opt(str), createdAt: time, updatedAt: time, completedAt: opt(time),
});

const weights = shape({ research: numbers, hypothesis: numbers });

const event: Obj = {};
const agentFields: Record<string, Record<string, Check>> = {
  'run.started': { milestoneId: str, provider, model: str, fields: list(str) },
  'run.reply': { valid: bool, usage: shape({ inputTokens: num, outputTokens: num }), costUsd: num, errorCount: num },
  'run.failed': { kind: str },
  'plan.proposed': { proposalId: str, taskCount: num },
  'plan.decided': { proposalId: str, decision: oneOf('approved', 'declined', 'undone') },
  'task.verified': { taskId: str, method: oneOf('criterion', 'session') },
  'milestone.achieved': { milestoneId: str },
};
for (const [type, fields] of Object.entries(agentFields)) event[type] = shape({ id, at: time, runId: str, ...fields });
const agentEvent: Check = v => isObj(v) && typeof v.type === 'string' && Object.hasOwn(event, v.type) && (event[v.type] as Check)(v);

/** Every list in the file: where it goes, the version that added it, what to call one record, and what one must hold. */
const LISTS = [
  { key: 'projects', to: 'projects', since: 1, label: 'Objective', check: shape({ id, name: str, goal: str }) },
  { key: 'tasks', to: 'tasks', since: 1, label: 'Task', check: task },
  {
    key: 'focusSessions', to: 'sessions', since: 1, label: 'Focus session',
    check: shape({
      id, taskId: str, startedAt: time, endedAt: time, plannedMin: num, activeMin: num, interruptions: num, outcome: oneOf('done', 'partial', 'none'),
      focusRating: opt(oneOf(1, 2, 3, 4, 5)), estimateFeel: opt(oneOf('shorter', 'accurate', 'longer')), remaining: opt(str), capacityAtStart: opt(num), plannedStart: opt(time),
    }),
  },
  { key: 'checkIns', to: 'reports', since: 1, label: 'Check-in', check: shape({ id, recordedAt: time, energy: opt(num), fatigue: opt(num), focus: opt(num), mood: opt(num), notes: opt(str) }) },
  {
    key: 'decisions', to: 'recommendations', since: 1, label: 'Decision',
    check: shape({
      id, createdAt: time, kind: oneOf('start_now', 'move', 'defer_to_tomorrow', 'calibrate'), taskId: str, proposedStart: opt(time), proposedEnd: opt(time),
      previousStart: opt(orNull(time)), reason: str, score: opt(num), factors: list(shape({ key: str, label: str, value: num, weight: num, points: num })), confidence,
      inputs: shape({ capacity: num, capacityConfidence: confidence, windowMin: num, missingSignals: list(str) }),
      calibration: opt(shape({ previous: weights, proposed: weights, brier: shape({ current: num, proposed: num }), sessions: num, checkIns: num })),
      decision: opt(oneOf('approved', 'dismissed', 'undone')), decidedAt: opt(time),
    }),
  },
  { key: 'timeBlocks', to: 'events', since: 1, label: 'Time block', check: shape({ id, title: str, detail: opt(str), start: time, end: time, source: oneOf('parabolic'), calendarId: opt(str), kind: oneOf('meeting', 'personal', 'training', 'other'), allDay: opt(bool) }) },
  { key: 'estimateDays', to: 'estimateDays', since: 2, label: 'Daily estimate', check: shape({ id, date: str, day: time, readiness: num, estimateAt10: num, plannedCount: num }) },
  { key: 'goals', to: 'milestones', since: 3, label: 'Goal', check: shape({ id, projectId: str, title: str, doneWhen: str, deadline: opt(time), importance: num, status: oneOf('open', 'achieved', 'dropped'), createdAt: time, achievedAt: opt(time) }) },
  {
    key: 'planProposals', to: 'planProposals', since: 3, label: 'Plan',
    check: shape({
      id, milestoneId: str, createdAt: time, source: shape({ provider, model: str }),
      draft: shape({ summary: str, questions: list(str), tasks: list(shape({ key: str, title: str, kind, demand, estimateMin: num, dependsOn: list(str), firstStep: str, doneWhen: str, reason: str })) }),
      decision: opt(oneOf('approved', 'declined')), decidedAt: opt(time), taskIds: list(str),
    }),
  },
  { key: 'agentEvents', to: 'agentEvents', since: 3, label: 'Log entry', check: agentEvent },
] as const;

function utf8Bytes(text: string): number {
  // Three bytes is the most a UTF-16 unit can take, so a short text needs no count.
  if (text.length * 3 <= MAX_IMPORT_BYTES) return text.length;
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 || (c >= 0xd800 && c <= 0xdfff) ? 2 : 3;
  }
  return n;
}

function readSettings(v: unknown): ImportData['settings'] | null {
  if (!shape({ timeZone: str, workdayStart: num, workdayEnd: num, adaptToHealth: bool, minWindowMin: num })(v)) return null;
  const { timeZone, workdayStart, workdayEnd, adaptToHealth, minWindowMin } = v as ImportData['settings'];
  if (workdayStart < 0 || workdayEnd > 24 * 60 || workdayEnd - workdayStart < 240 || minWindowMin < 0) return null;
  return { timeZone, workdayStart, workdayEnd, adaptToHealth, minWindowMin };
}

function readBias(v: unknown): ImportData['bias'] | null {
  if (!isObj(v) || !KINDS.every(k => num(v[k]) && (v[k] as number) > 0)) return null;
  return Object.fromEntries(KINDS.map(k => [k, v[k]])) as ImportData['bias'];
}

/** A saved city, or null when the value is not one. Only its known fields, with the coordinates rounded. */
export function readPlace(v: unknown): Place | null {
  if (!shape({ name: str, detail: opt(str), lat: num, lon: num })(v)) return null;
  const { name, detail, lat, lon } = v as Place;
  return { name, ...(detail !== undefined ? { detail } : {}), lat: roundCoord(lat), lon: roundCoord(lon) };
}

/** Whether the file picker's error means the person closed it. The message is checked too: a minified build may rename the code. */
export function pickCancelled(e: unknown): boolean {
  const { code, message } = (typeof e === 'object' && e !== null ? e : {}) as { code?: unknown; message?: unknown };
  return code === 'ERR_PICKER_CANCELLED' || code === 'ERR_FILE_PICKING_CANCELLED' || /cancell?ed by the user/i.test(String(message ?? ''));
}

const fail = (problem: string): ImportResult => ({ ok: false, problem });

export function parseImport(text: string): ImportResult {
  if (utf8Bytes(text) > MAX_IMPORT_BYTES) return fail(TOO_LARGE);
  let file: unknown;
  try {
    file = JSON.parse(text, (key, value: unknown) => (key === '__proto__' ? undefined : value));
  } catch {
    return fail(NOT_EXPORT);
  }
  if (!isObj(file) || file.format !== EXPORT_FORMAT) return fail(NOT_EXPORT);
  const { version, exportedAt } = file;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return fail(NOT_EXPORT);
  if (version > EXPORT_VERSION) return fail(NEWER);
  if (typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))) return fail(NOT_EXPORT);

  const lists: Record<string, unknown[]> = {};
  for (const { key, to, since, label, check } of LISTS) {
    const items = version < since ? [] : file[key];
    // Missing from a version that writes it means a damaged file; taking it as empty would delete what is on the phone.
    if (!Array.isArray(items)) return fail(MISSING);
    const bad = items.findIndex(x => !check(x));
    if (bad >= 0) return fail(`${label} ${bad + 1} in this file can’t be read. Nothing was changed.`);
    if (new Set(items.map(x => (x as { id: string }).id)).size !== items.length) return fail(DUPLICATE);
    lists[to] = items;
  }

  const v4 = version >= 4;
  const settings = readSettings(file.settings);
  const bias = readBias(file.estimateBias);
  const name = v4 ? file.name : '';
  const lateAccepted = v4 ? file.lateAccepted : [];
  const city = v4 ? file.weatherPlace : null;
  const weatherPlace = city === null ? null : readPlace(city);
  if (!settings || !bias || typeof name !== 'string' || !list(str)(lateAccepted) || (city !== null && !weatherPlace)) return fail(SETTINGS);

  return {
    ok: true,
    exportedAt,
    incomplete: file.incomplete === true,
    data: { ...(lists as Omit<ImportData, 'settings' | 'bias' | 'name' | 'lateAccepted' | 'weatherPlace'>), settings, bias, name: name.slice(0, 40), lateAccepted: lateAccepted as string[], weatherPlace },
  };
}
