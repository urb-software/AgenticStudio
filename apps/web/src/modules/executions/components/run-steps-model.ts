import type { RunOutput, RunStepSummaryOutput } from '../../../platform/api';
import { formatDuration } from '@/shared/lib/duration';

export type RunStepFacts = RunStepSummaryOutput;

/** What the operator reads for a Run step's outcome. */
export const STEP_OUTCOME_WORD: Record<RunStepFacts['outcome'], string> = {
  done: 'Done',
  question: 'Asked a Question',
  usage_limit: 'Usage limit',
  failed: 'Failed',
  timed_out: 'Timed out',
  cancelled: 'Cancelled',
  working: 'Working',
  waiting: 'Waiting for a worker',
  not_recorded: 'Not recorded',
};

/**
 * The Run steps of an entry, in order. A step with no row (no Phase) belongs to no entry; a Run
 * that keeps no part and round numbers matches by Phase alone.
 */
export function stepsOfEntry(
  run: RunOutput,
  entry: { position: number; part: number; round: number },
): RunStepFacts[] {
  const tracked = run.usage !== null;
  return (run.runSteps ?? []).filter(
    (step) =>
      step.phase === entry.position &&
      (!tracked || (step.part === entry.part && step.round === entry.round)),
  );
}

/**
 * Milliseconds a step took, its attempts added up; `null` when a time is missing. While it works,
 * the running attempt counts to `now`.
 */
export function stepMillis(step: RunStepFacts, now: number): number | null {
  const ended = step.durationMs ?? 0;
  if (step.outcome === 'working' && step.finishedAt === null) {
    return step.startedAt === null ? null : ended + Math.max(0, now - Date.parse(step.startedAt));
  }
  // An attempt that never ended leaves the total unknown.
  if (step.finishedAt === null || step.startedAt === null) return null;
  return step.durationMs ?? Math.max(0, Date.parse(step.finishedAt) - Date.parse(step.startedAt));
}

/**
 * `4m 12s`; `40s so far` while a step works; `at least 4m 12s` when some time is missing;
 * `not recorded` when there is none.
 */
export function durationLabel(
  millis: number | null,
  { working, partial }: { working: boolean; partial: boolean },
): string {
  if (millis === null) return 'not recorded';
  return `${partial ? 'at least ' : ''}${formatDuration(millis)}${working ? ' so far' : ''}`;
}

export function stepDurationText(step: RunStepFacts, now: number): string {
  return durationLabel(stepMillis(step, now), {
    working: step.outcome === 'working',
    partial: false,
  });
}

/** The heading shows a working step as the word alone, so the heading never changes by itself. */
function headingDuration(step: RunStepFacts): string {
  return step.outcome === 'working' ? 'working' : stepDurationText(step, 0);
}

/** How long the Run waited for the operator after step `i` asked a Question; `null` if not known. */
export function waitedAfter(steps: readonly RunStepFacts[], i: number): number | null {
  const step = steps[i]!;
  const next = steps[i + 1];
  if (step.outcome !== 'question' || !next) return null;
  if (step.finishedAt === null || next.startedAt === null) return null;
  return Math.max(0, Date.parse(next.startedAt) - Date.parse(step.finishedAt));
}

/** Whether a Run step works now: the page then counts its seconds. */
export function hasWorkingStep(run: RunOutput): boolean {
  return (run.runSteps ?? []).some((step) => step.outcome === 'working');
}

/** What an entry's line shows: the sum of its steps, and the time the operator kept it waiting. */
export function entryTiming(steps: readonly RunStepFacts[], now: number) {
  let known = 0;
  let total = 0;
  let unknown = 0;
  let waited = 0;
  steps.forEach((step, i) => {
    const millis = stepMillis(step, now);
    if (millis === null) {
      unknown += 1;
    } else {
      known += 1;
      total += millis;
    }
    waited += waitedAfter(steps, i) ?? 0;
  });
  return {
    /** `null` when no step has a duration. */
    totalMillis: known === 0 ? null : total,
    working: steps.some((step) => step.outcome === 'working'),
    /** Some step has no time, so the total is at least this much. */
    partial: unknown > 0,
    waitedMillis: waited,
  };
}

/** The heading of each Run step's section in the Log tab, by the step's number. */
export function headingsOf(run: RunOutput): Map<number, string> {
  const phases = run.phases ?? [];
  return new Map(
    (run.runSteps ?? []).map((step) => {
      const phase = step.phase === undefined ? undefined : phases[step.phase];
      const where = [
        ...(phase === undefined ? [] : [phase.itemId ?? phase.agent.name]),
        ...(phase === undefined || step.round === undefined ? [] : [`round ${step.round}`]),
      ];
      return [
        step.index,
        [
          `Run step ${step.index}`,
          ...where,
          headingDuration(step),
          STEP_OUTCOME_WORD[step.outcome],
        ].join(' · '),
      ];
    }),
  );
}
