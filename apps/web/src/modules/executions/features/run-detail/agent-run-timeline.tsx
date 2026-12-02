'use client';

import {
  BanIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  GaugeIcon,
  HourglassIcon,
  LoaderCircleIcon,
  MessageCircleQuestionMarkIcon,
  TimerOffIcon,
  XIcon,
} from 'lucide-react';
import { useId, useState } from 'react';
import { formatDuration } from '@/shared/lib/duration';
import { cn } from '@/shared/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import type { RunOutput } from '../../../../platform/api';
import { useRunSteps } from '../../api/runs-queries';
import { PhaseUsageLine } from '../../components/phase-usage';
import {
  hasWorkingStep,
  STEP_OUTCOME_WORD,
  stepDurationText,
  waitedAfter,
  type RunStepFacts,
} from '../../components/run-steps-model';
import { useNow } from '../../components/use-now';
import { buildAgentTimeline, type StepItem } from './agent-run-timeline-model';
import { RunStepLog } from './run-step-log';
import { Label, Mark, Report } from './timeline-parts';

type Outcome = RunStepFacts['outcome'];

/** The outcome word always sits beside its icon, so colour is never the only signal. */
const OUTCOME: Record<Outcome, { icon: typeof CheckIcon; tone: string }> = {
  done: { icon: CheckIcon, tone: 'text-run-succeeded' },
  question: { icon: MessageCircleQuestionMarkIcon, tone: 'text-run-awaiting' },
  usage_limit: { icon: GaugeIcon, tone: 'text-run-awaiting' },
  failed: { icon: XIcon, tone: 'text-run-failed' },
  timed_out: { icon: TimerOffIcon, tone: 'text-run-failed' },
  cancelled: { icon: BanIcon, tone: 'text-text-muted' },
  working: { icon: LoaderCircleIcon, tone: 'text-run-running' },
  waiting: { icon: HourglassIcon, tone: 'text-run-queued' },
  not_recorded: { icon: CircleDashedIcon, tone: 'text-text-muted' },
};

/** What the agent reported at the end of a Run step: the stored result of a step that finished. */
function StepReport({ run, step }: { run: RunOutput; step: RunStepFacts }) {
  const { data: results } = useRunSteps(run.id);
  const result = results?.get(step.index);
  if (!results) return null;
  const text = result?.outcome === 'done' ? result.summary : null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label>Report</Label>
      {text ? (
        <Report text={text} />
      ) : (
        <p data-testid="run-step-no-report" className="m-0 text-small text-text-muted">
          No report.
        </p>
      )}
    </div>
  );
}

function StepEntry({
  run,
  step,
  waited,
  now,
  recorded,
  opened,
  onToggle,
}: {
  run: RunOutput;
  step: RunStepFacts;
  waited: number | null;
  now: number;
  recorded: boolean;
  opened: boolean;
  onToggle: () => void;
}) {
  const bodyId = useId();
  const { icon: Icon, tone } = OUTCOME[step.outcome];
  return (
    <li
      data-testid="run-timeline-entry"
      data-timeline-key={`step-${step.index}`}
      data-outcome={step.outcome}
      aria-current={step.outcome === 'working' ? 'step' : undefined}
      className="border-t border-border first:border-t-0"
    >
      <h3 className="m-0 text-body font-normal">
        <button
          type="button"
          aria-expanded={opened}
          aria-controls={opened ? bodyId : undefined}
          onClick={onToggle}
          className="flex w-full min-w-0 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 border-0 bg-transparent px-3.5 py-2.5 text-left text-text hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11"
        >
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-text-dim transition-transform',
              opened && 'rotate-90',
            )}
          />
          <span className="font-medium">Run step {step.index}</span>
          <span className={cn('inline-flex shrink-0 items-center gap-1.5 font-medium', tone)}>
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <span data-testid="run-step-outcome">{STEP_OUTCOME_WORD[step.outcome]}</span>
          </span>
          <span className="min-w-0 text-small text-text-muted">
            <span data-testid="run-entry-duration" className="tabular-nums">
              {stepDurationText(step, now)}
            </span>
            {' · '}
            <PhaseUsageLine
              usage={step.usage}
              recorded={recorded}
              figure="cost"
              testId="run-entry-cost"
            />
            {waited === null ? null : (
              <>
                {' · '}
                <span data-testid="run-entry-waited">
                  waited {formatDuration(waited)} for an answer
                </span>
              </>
            )}
          </span>
        </button>
      </h3>
      {opened ? (
        <div id={bodyId} className="flex min-w-0 flex-col gap-3 px-3.5 pb-3.5 pl-3.5 md:pl-12">
          <p className="m-0 text-small text-text-muted">
            <span className="font-medium text-text-dim">Tokens and cost: </span>
            <PhaseUsageLine usage={step.usage} recorded={recorded} testId="run-entry-usage" />
          </p>
          {step.outcome === 'done' ? <StepReport run={run} step={step} /> : null}
          <section
            aria-label={`Log of Run step ${step.index}`}
            className="flex min-w-0 flex-col gap-1.5"
          >
            <Label>Log</Label>
            <RunStepLog run={run} step={step} />
          </section>
        </div>
      ) : null}
    </li>
  );
}

/**
 * A Run started with an agent as one timeline: an entry per Run step, with the Questions and
 * Answers, the Follow-ups and the resumes after the usage limit between them. Agent and operator
 * text is plain text. The newest entry is open, so a working step shows its log live.
 */
export function AgentRunTimeline({ run }: { run: RunOutput }) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const now = useNow(hasWorkingStep(run));
  const items = buildAgentTimeline(run);
  if (items.length === 0) return null;
  const steps = items.filter((item): item is StepItem => item.kind === 'step');
  const newest = steps.at(-1)?.key ?? null;
  const working = steps.find((item) => item.step.outcome === 'working');
  const recorded = run.usage !== null;
  return (
    <Card aria-labelledby="run-timeline-title">
      <CardHeader>
        <CardTitle id="run-timeline-title">Timeline</CardTitle>
      </CardHeader>
      <CardContent>
        <p role="status" data-testid="run-timeline-live" className="sr-only">
          {working ? `Working now: Run step ${working.step.index}` : ''}
        </p>
        <ol
          aria-label="Timeline"
          className="m-0 list-none overflow-hidden rounded-md border border-border bg-surface p-0"
        >
          {items.map((item) => {
            if (item.kind !== 'step') return <Mark key={item.key} mark={item} />;
            const open = toggled[item.key] ?? item.key === newest;
            return (
              <StepEntry
                key={item.key}
                run={run}
                step={item.step}
                waited={waitedAfter(
                  steps.map((entry) => entry.step),
                  steps.indexOf(item),
                )}
                now={now}
                recorded={recorded}
                opened={open}
                onToggle={() => setToggled({ ...toggled, [item.key]: !open })}
              />
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
