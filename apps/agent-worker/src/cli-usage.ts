import { type StepUsage, stepUsageSchema } from '@agentic-studio/contracts';

/** Helpers for the Token usage a provider CLI reports in its own output. */

/**
 * A count the CLI reported: 0 when it left the field out, `null` when it is present but not a
 * non-negative whole number (the step then reports no figures at all).
 */
export function tokenCount(value: unknown): number | null {
  if (value === undefined || value === null) return 0;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * The step's usage when every figure is valid under the worker protocol, else `undefined`: a bad
 * figure never fails the step and is never reported.
 */
export function checkedUsage(candidate: unknown): StepUsage | undefined {
  const parsed = stepUsageSchema.safeParse(candidate);
  return parsed.success ? parsed.data : undefined;
}

/** The model to report: the one the CLI named, else the one the step was asked for. */
export function reportedModel(named: string | undefined, requested: string | undefined): string {
  if (named !== undefined && named.trim() !== '') return named.trim();
  return requested !== undefined && requested !== '' ? requested : 'unknown';
}
