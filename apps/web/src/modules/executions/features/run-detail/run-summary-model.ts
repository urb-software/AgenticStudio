import type { RunOutput, RunUsageOutput } from '../../../../platform/api';
import { durationLabel, entryTiming } from '../../components/run-steps-model';
import { RUN_STATE_VIEW } from '../../components/run-presentation';
import { FINAL_STATES } from '../../components/run-states';
import { inlineCost, isEmpty, reportedNothing, totalTokens } from '../../components/run-usage';

type Phase = NonNullable<RunOutput['phases']>[number];

/** The Phase the Run is in: the one working, else the next one to start, else the last. */
function currentPhase(run: RunOutput): Phase | undefined {
  const phases = run.phases ?? [];
  return (
    phases.find((phase) => phase.state === 'running') ??
    phases.find((phase) => phase.state === 'pending') ??
    phases.at(-1)
  );
}

export const phaseName = (phase: Phase) => phase.itemId ?? phase.agent.name;

/** Where the Run is, in words: its Phase, a Checkpoint it waits at, or how it ended. */
export function whereText(run: RunOutput): string {
  const followUp = run.followUps > 0 ? [`Follow-up ${run.followUps}`] : [];
  if (FINAL_STATES.includes(run.state)) {
    const notPassed = run.reviewNotPassed ? ['review not passed'] : [];
    return [RUN_STATE_VIEW[run.state].label, ...followUp, ...notPassed].join(' · ');
  }
  const cancelling = run.cancelRequestedAt ? ['cancel requested'] : [];
  if (run.waiting?.reason === 'checkpoint' && run.waiting.checkpoint) {
    const waiting = `Checkpoint ${run.waiting.checkpoint.id}, waiting for you`;
    return [waiting, ...followUp, ...cancelling].join(' · ');
  }
  const phase = run.workflow ? currentPhase(run) : undefined;
  const state = {
    queued: ['queued'],
    preparing: ['preparing'],
    waiting_for_operator: ['waiting for you'],
    running: [],
    succeeded: [],
    failed: [],
    cancelled: [],
    timed_out: [],
  }[run.state];
  if (phase === undefined) {
    return [RUN_STATE_VIEW[run.state].label, ...followUp, ...cancelling].join(' · ');
  }
  return [phaseName(phase), ...state, ...followUp, ...cancelling].join(' · ');
}

const COUNT = new Intl.NumberFormat('en-US');

/** The total tokens and the Estimated cost as two figures, each in the words of its state. */
function usageFigures(usage: RunUsageOutput | null): { tokens: string; cost: string } {
  if (usage === null) return { tokens: 'not recorded', cost: 'not recorded' };
  if (isEmpty(usage)) return { tokens: 'none yet', cost: 'none yet' };
  if (reportedNothing(usage)) {
    return { tokens: 'no figures reported (incomplete)', cost: inlineCost(usage) };
  }
  return {
    tokens: `${COUNT.format(totalTokens(usage))} tokens${usage.complete ? '' : ' (incomplete)'}`,
    cost: inlineCost(usage),
  };
}

/** The time the Run steps worked, never read as the time since the start. */
export function workingTimeText(run: RunOutput, now: number): string {
  const steps = run.runSteps;
  if (steps === undefined) return 'not recorded';
  if (steps.length === 0) return 'none yet';
  const timing = entryTiming(steps, now);
  return durationLabel(timing.totalMillis, timing);
}

export interface SummaryFact {
  term: string;
  value: string;
  hint?: string;
}

/** The facts of the summary bar, in the order they are read; send-backs only for a Workflow Run. */
export function summaryFacts(run: RunOutput, now: number): SummaryFact[] {
  const figures = usageFigures(run.usage);
  const budget = run.stepBudget === undefined ? '' : ` of ${run.stepBudget}`;
  return [
    { term: 'Where', value: whereText(run) },
    {
      term: 'Working time',
      value: workingTimeText(run, now),
      hint: 'The time the Run steps worked, not the time since the Run started.',
    },
    { term: 'Run steps', value: `${run.steps.used}${budget}` },
    { term: 'Tokens', value: figures.tokens },
    { term: 'Estimated cost', value: figures.cost },
    ...(run.sendBacks
      ? [{ term: 'Send-backs', value: `${run.sendBacks.used} of ${run.sendBacks.limit}` }]
      : []),
  ];
}
