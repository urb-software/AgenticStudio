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
import { type Ref, useId, useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { formatDuration } from '@/shared/lib/duration';
import { StatusPill } from '@/shared/components/status-pill';
import { cn } from '@/shared/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import type { RunOutput } from '../../../../platform/api';
import { PhaseUsageLine } from '../../components/phase-usage';
import { PROVIDER_LABEL } from '../../components/run-presentation';
import { useNow } from '../../components/use-now';
import { FindingItem } from './finding-item';
import { Label, Mark, plural, Report } from './timeline-parts';
import { RunStepLog } from './run-step-log';
import {
  durationLabel,
  entryTiming,
  hasWorkingStep,
  STEP_OUTCOME_WORD,
  stepDurationText,
  stepsOfEntry,
  waitedAfter,
  type RunStepFacts,
} from '../../components/run-steps-model';
import { buildTimeline, entryOpenedByDefault, type TimelineEntry } from './run-timeline-model';

type State = TimelineEntry['state'];

/** The state word is always shown beside its icon, so colour is never the only signal. */
const STATE: Record<State, { word: string; icon: typeof CheckIcon; tone: string }> = {
  pending: { word: 'Pending', icon: CircleDashedIcon, tone: 'text-run-queued' },
  running: { word: 'Running', icon: LoaderCircleIcon, tone: 'text-run-running' },
  done: { word: 'Done', icon: CheckIcon, tone: 'text-run-succeeded' },
  failed: { word: 'Did not finish', icon: XIcon, tone: 'text-run-failed' },
};

const VERDICT_VIEW = {
  approved: { pill: 'succeeded', label: 'Approved' },
  changes_requested: { pill: 'awaiting', label: 'Changes requested' },
} as const;

function EntryState({ state }: { state: State }) {
  const view = STATE[state];
  const Icon = view.icon;
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 font-medium', view.tone)}>
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span data-testid="run-entry-state">{view.word}</span>
    </span>
  );
}

const STEP_ICON: Record<RunStepFacts['outcome'], typeof CheckIcon> = {
  done: CheckIcon,
  question: MessageCircleQuestionMarkIcon,
  usage_limit: GaugeIcon,
  failed: XIcon,
  timed_out: TimerOffIcon,
  cancelled: BanIcon,
  working: LoaderCircleIcon,
  waiting: HourglassIcon,
  not_recorded: CircleDashedIcon,
};

function RunStepRow({
  run,
  step,
  waited,
  now,
}: {
  run: RunOutput;
  step: RunStepFacts;
  waited: number | null;
  now: number;
}) {
  const [opened, setOpened] = useState(false);
  const bodyId = useId();
  const Icon = STEP_ICON[step.outcome];
  return (
    <li data-testid="run-step" className="flex min-w-0 flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={opened}
        aria-controls={opened ? bodyId : undefined}
        onClick={() => setOpened(!opened)}
        className="flex w-full min-w-0 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-sm border-0 bg-transparent p-0 text-left text-small text-text hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11"
      >
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 text-text-dim transition-transform',
            opened && 'rotate-90',
          )}
        />
        <span className="font-medium">Run step {step.index}</span>
        <span className="text-text-muted tabular-nums">{stepDurationText(step, now)}</span>
        <span className="inline-flex items-center gap-1.5 text-text-muted">
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          {STEP_OUTCOME_WORD[step.outcome]}
        </span>
      </button>
      {waited === null ? null : (
        <p className="m-0 pl-7 text-small text-text-muted">
          Waited {formatDuration(waited)} for an answer
        </p>
      )}
      {opened ? (
        <div id={bodyId} className="min-w-0 pl-7">
          <RunStepLog run={run} step={step} />
        </div>
      ) : null}
    </li>
  );
}

function EntrySteps({
  run,
  steps,
  now,
}: {
  run: RunOutput;
  steps: readonly RunStepFacts[];
  now: number;
}) {
  return (
    <section aria-label="Run steps" className="flex min-w-0 flex-col gap-1.5">
      <Label>Run steps</Label>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {steps.map((step, i) => (
          <RunStepRow
            key={step.index}
            run={run}
            step={step}
            waited={waitedAfter(steps, i)}
            now={now}
          />
        ))}
      </ol>
    </section>
  );
}

function EntryBody({
  run,
  entry,
  steps,
  now,
  recorded,
  notPassed,
  onShowFile,
}: {
  run: RunOutput;
  entry: TimelineEntry;
  steps: readonly RunStepFacts[];
  now: number;
  recorded: boolean;
  notPassed: boolean;
  onShowFile: ((path: string) => void) | undefined;
}) {
  const { agent } = entry.phase;
  return (
    <div className="flex min-w-0 flex-col gap-3 px-3.5 pb-3.5 pl-3.5 md:pl-12">
      <p className="m-0 flex flex-wrap gap-x-3 gap-y-1 text-small text-text-muted">
        <span>
          {PROVIDER_LABEL[agent.provider]} · model{' '}
          <span className="font-mono text-code break-all">{agent.model}</span>
        </span>
        <span>
          <span className="font-medium text-text-dim">Tokens and cost: </span>
          <PhaseUsageLine usage={entry.usage} recorded={recorded} testId="run-entry-usage" />
        </span>
      </p>
      {steps.length > 0 ? <EntrySteps run={run} steps={steps} now={now} /> : null}
      <div className="flex min-w-0 flex-col gap-1">
        <Label>Report</Label>
        {!entry.reportKept ? (
          <p data-testid="run-entry-no-report" className="m-0 text-small text-text-muted">
            Report not kept.
          </p>
        ) : entry.summary ? (
          <Report text={entry.summary} />
        ) : (
          <p className="m-0 text-small text-text-muted">
            {entry.state === 'running' ? 'Nothing reported yet.' : 'No report.'}
          </p>
        )}
      </div>
      {notPassed ? (
        <p data-testid="review-not-passed" className="m-0 text-small font-medium text-run-awaiting">
          Review not passed: the review asked for changes. The run still delivers its pull request,
          and the findings stay open.
        </p>
      ) : null}
      {entry.findings.length > 0 ? (
        <section
          aria-label={`Findings of ${entry.phase.itemId}, round ${entry.round}`}
          className="flex min-w-0 flex-col gap-1.5"
        >
          <Label>{plural(entry.findings.length, 'finding', 'findings')}</Label>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {entry.findings.map((finding, index) => (
              <FindingItem key={index} finding={finding} onShowFile={onShowFile} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** The one line of an entry: what it is, where it is in the Run, and its figures. */
function EntryLine({
  entry,
  steps,
  now,
  recorded,
  opened,
  notPassed,
}: {
  entry: TimelineEntry;
  steps: readonly RunStepFacts[];
  now: number;
  recorded: boolean;
  opened: boolean | null;
  notPassed: boolean;
}) {
  const timing = steps.length === 0 ? null : entryTiming(steps, now);
  const { phase } = entry;
  const verdict = entry.verdict === null ? null : VERDICT_VIEW[entry.verdict];
  return (
    <>
      {opened === null ? null : (
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 text-text-dim transition-transform',
            opened && 'rotate-90',
          )}
        />
      )}
      <EntryState state={entry.state} />{' '}
      <span className="min-w-0 font-medium break-all">
        <span className="font-mono text-code">{phase.itemId ?? phase.agent.name}</span>{' '}
        <span className="font-normal text-text-muted">{phase.kind}</span>
      </span>{' '}
      <span className="text-small text-text-muted">Round {entry.round}</span>{' '}
      {verdict ? (
        <StatusPill status={verdict.pill}>
          <span className="sr-only">Verdict: </span>
          {verdict.label}
        </StatusPill>
      ) : null}{' '}
      {notPassed ? (
        <span className="text-small font-medium text-run-awaiting">Review not passed</span>
      ) : null}{' '}
      {entry.state === 'pending' ? null : (
        <span className="min-w-0 text-small text-text-muted">
          <span className="font-mono text-code break-all">{phase.agent.name}</span>
          {entry.steps === null ? null : <> · {plural(entry.steps, 'run step', 'run steps')}</>}
          {timing === null ? null : (
            <>
              {' · '}
              <span data-testid="run-entry-duration" className="tabular-nums">
                {durationLabel(timing.totalMillis, timing)}
              </span>
              {timing.waitedMillis > 0 ? (
                <>
                  {' · '}
                  <span data-testid="run-entry-waited">
                    waited {formatDuration(timing.waitedMillis)} for an answer
                  </span>
                </>
              ) : null}
            </>
          )}
          {' · '}
          <PhaseUsageLine
            usage={entry.usage}
            recorded={recorded}
            figure="cost"
            testId="run-entry-cost"
          />
        </span>
      )}
    </>
  );
}

function Entry({
  run,
  entry,
  now,
  recorded,
  opened,
  onToggle,
  notPassed,
  onShowFile,
}: {
  run: RunOutput;
  entry: TimelineEntry;
  now: number;
  recorded: boolean;
  opened: boolean;
  onToggle: () => void;
  notPassed: boolean;
  onShowFile: ((path: string) => void) | undefined;
}) {
  const bodyId = useId();
  const steps = stepsOfEntry(run, entry);
  const row = 'flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 text-left';
  return (
    <li
      data-testid="run-timeline-entry"
      data-timeline-key={entry.key}
      data-state={entry.state}
      aria-current={entry.state === 'running' ? 'step' : undefined}
      className="border-t border-border first:border-t-0"
    >
      {entry.state === 'pending' ? (
        // Nothing has happened yet, so there is nothing to open.
        <div className={cn(row, 'text-text-muted')}>
          <EntryLine
            entry={entry}
            steps={steps}
            now={now}
            recorded={recorded}
            opened={null}
            notPassed={false}
          />
        </div>
      ) : (
        <>
          <h3 className="m-0 text-body font-normal">
            <button
              type="button"
              aria-expanded={opened}
              aria-controls={opened ? bodyId : undefined}
              onClick={onToggle}
              className={cn(
                row,
                'cursor-pointer border-0 bg-transparent text-text hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11',
              )}
            >
              <EntryLine
                entry={entry}
                steps={steps}
                now={now}
                recorded={recorded}
                opened={opened}
                notPassed={notPassed}
              />
            </button>
          </h3>
          {opened ? (
            <div id={bodyId}>
              <EntryBody
                run={run}
                entry={entry}
                steps={steps}
                now={now}
                recorded={recorded}
                notPassed={notPassed}
                onShowFile={onShowFile}
              />
            </div>
          ) : null}
        </>
      )}
    </li>
  );
}

export interface TimelineHandle {
  /** Opens the entry with this key, moves focus to it and scrolls it into view. */
  reveal: (key: string) => boolean;
}

/**
 * A Workflow Run as one timeline: an entry per execution of a Phase in a round, and the marks of a
 * send-back, a Checkpoint and a Follow-up between them. Agent and operator text is plain text.
 */
export function RunTimeline({
  run,
  onShowFile,
  handle,
}: {
  run: RunOutput;
  onShowFile?: (path: string) => void;
  handle?: Ref<TimelineHandle>;
}) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const list = useRef<HTMLOListElement>(null);
  useImperativeHandle(handle, () => ({
    reveal(key) {
      const target = [
        ...(list.current?.querySelectorAll<HTMLElement>('[data-timeline-key]') ?? []),
      ].find((element) => element.dataset.timelineKey === key);
      if (!target) return false;
      flushSync(() => setToggled((previous) => ({ ...previous, [key]: true })));
      (target.querySelector<HTMLElement>('h3 button') ?? target).focus({ preventScroll: true });
      target.scrollIntoView?.({ block: 'center' });
      return true;
    },
  }));
  const now = useNow(hasWorkingStep(run));
  const { phases, workflow } = run;
  if (!workflow || !phases || phases.length === 0) return null;
  const recorded = run.usage !== null;
  const items = buildTimeline(run);
  const defaultOpen = entryOpenedByDefault(items, run);
  const current = items.find(
    (item): item is TimelineEntry => item.kind === 'entry' && item.state === 'running',
  );
  return (
    <Card aria-labelledby="run-timeline-title">
      <CardHeader>
        <CardTitle id="run-timeline-title" className="break-all">
          Timeline of {workflow.name}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p role="status" data-testid="run-timeline-live" className="sr-only">
          {current
            ? `Working now: ${current.phase.itemId}, ${current.phase.kind}, round ${current.round}`
            : ''}
        </p>
        <ol
          ref={list}
          aria-label="Timeline"
          className="m-0 list-none overflow-hidden rounded-md border border-border bg-surface p-0"
        >
          {items.map((item) =>
            item.kind === 'entry' ? (
              <Entry
                key={item.key}
                run={run}
                entry={item}
                now={now}
                recorded={recorded}
                opened={toggled[item.key] ?? item.key === defaultOpen}
                onToggle={() =>
                  setToggled({
                    ...toggled,
                    [item.key]: !(toggled[item.key] ?? item.key === defaultOpen),
                  })
                }
                notPassed={item.key === defaultOpen}
                onShowFile={onShowFile}
              />
            ) : (
              <Mark key={item.key} mark={item} />
            ),
          )}
        </ol>
        <p data-testid="run-workflow-usage" className="m-0 mt-3 text-small text-text-muted">
          <span className="font-medium text-text-dim">Workflow total:</span>{' '}
          <PhaseUsageLine usage={run.usage} recorded={recorded} />
        </p>
        {run.usage !== null &&
        !run.usage.complete &&
        phases.every((phase) => phase.usage === null || phase.usage.complete) ? (
          <p data-testid="run-workflow-usage-note" className="m-0 mt-1 text-small text-text-muted">
            A step ended before it was recorded; it belongs to no Phase.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
