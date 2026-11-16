/** The model port. A provider is stateless and cannot read or change the plan, the calendar or health data. */
import type { ModelUsage, ProviderId, RunFailure } from '@parabolic/shared';

export type { ProviderId, ModelUsage };
export type JobId = 'plan.decompose';

export interface ModelRequest {
  job: JobId;
  system: string;
  user: string;
  /** Sent where the provider supports it. The caller validates the reply either way. */
  schema: Record<string, unknown>;
  maxOutputTokens: number;
  effort: 'low' | 'medium' | 'high';
}

export type ModelResult =
  | { status: 'ok'; text: string; usage: ModelUsage; model: string }
  | { status: 'refused' }
  | { status: 'failed'; kind: Exclude<RunFailure, 'refused' | 'invalid'>; httpStatus?: number };

/**
 * The part of an AbortSignal the port needs. A real AbortSignal fits it, and the package stays free of DOM types.
 * An adapter makes its own controller for the timeout and forwards this one's abort to it.
 */
export interface CancelSignal {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/** Errors are values and carry no content. */
export interface ModelProvider {
  readonly id: ProviderId;
  readonly label: string;
  complete(req: ModelRequest, model: string, signal: CancelSignal): Promise<ModelResult>;
}
