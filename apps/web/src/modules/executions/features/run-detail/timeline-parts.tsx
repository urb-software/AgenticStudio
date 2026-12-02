'use client';

import {
  BanIcon,
  CheckIcon,
  CircleDashedIcon,
  CornerDownRightIcon,
  FlagIcon,
  FlagTriangleRightIcon,
  GaugeIcon,
  HourglassIcon,
  LoaderCircleIcon,
  MessageCircleQuestionMarkIcon,
  MessageSquareIcon,
  PlayIcon,
  TimerOffIcon,
  Undo2Icon,
  XIcon,
} from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { StatusPill } from '@/shared/components/status-pill';
import { formatExactTime } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { FAILURE_MESSAGE, RUN_STATE_VIEW } from '../../components/run-presentation';
import type { RunStepFacts } from '../../components/run-steps-model';
import type { TimelineMark } from './run-timeline-model';

/** The icon of a Run step's outcome; its word always sits beside it. */
export const STEP_ICON: Record<RunStepFacts['outcome'], typeof CheckIcon> = {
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

/** Reports longer than this many lines, or characters, are shortened. */
const SHORT_LINES = 6;
const SHORT_CHARS = 480;

/** What an agent reported, as plain text, shortened with a control to read all of it. */
export function Report({ text, at }: { text: string; at?: string | null }) {
  const [all, setAll] = useState(false);
  const id = useId();
  const long = text.split('\n').length > SHORT_LINES || text.length > SHORT_CHARS;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {at ? <When at={at} /> : null}
      <p
        id={id}
        data-testid="run-entry-report"
        className={cn(
          'm-0 max-w-[70ch] text-small break-words whitespace-pre-wrap text-text-muted',
          long && !all && 'line-clamp-6',
        )}
      >
        {text}
      </p>
      {long ? (
        <button
          type="button"
          aria-expanded={all}
          aria-controls={id}
          onClick={() => setAll(!all)}
          className="cursor-pointer border-0 bg-transparent p-0 text-small text-brand underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11"
        >
          {all ? 'Show less' : 'Read all'}
        </button>
      ) : null}
    </div>
  );
}

export function Label({ children }: { children: ReactNode }) {
  return <h4 className="m-0 text-caption font-medium text-text-dim">{children}</h4>;
}

/** A mark is not in the tab order; a choice in the progress strip moves focus to it. */
const MARK_FOCUS =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

const DELIVERY_WORDS: Record<
  NonNullable<NonNullable<Extract<TimelineMark, { kind: 'part_end' }>['end']>['delivery']>,
  string
> = {
  delivered: 'the draft pull request was delivered',
  none: 'no changes, nothing pushed',
  failed: 'the delivery failed',
};

export function When({ at }: { at: string | null }) {
  return at === null ? null : (
    <time dateTime={at} className="text-caption text-text-dim tabular-nums">
      {formatExactTime(new Date(at))}
    </time>
  );
}

const TEXT = 'min-w-0 break-words whitespace-pre-wrap text-text';

/** The options a Question offered, the recommended one marked. Plain text only. */
function Options({
  options,
  recommendation,
}: {
  options: readonly string[];
  recommendation: string | null;
}) {
  return (
    <ul
      aria-label="Options offered"
      className="m-0 flex basis-full list-none flex-col gap-1 p-0 text-text-muted"
    >
      {/* Keyed by position: the agent may offer the same text twice. */}
      {options.map((option, index) => (
        <li key={`${index}-${option}`} className="flex flex-wrap items-center gap-2">
          <span className="break-words whitespace-pre-wrap">{option}</span>
          {option === recommendation ? (
            <span className="rounded-sm border border-border-strong px-1.5 text-caption font-medium">
              Recommended
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * What happens between two entries: a send-back, a Checkpoint, a Question and its Answer, a resume
 * after the usage limit, the end of a part and a Follow-up. Every text is plain text.
 */
export function Mark({ mark }: { mark: TimelineMark }) {
  const base =
    'flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-border bg-surface-raised px-3.5 py-2 text-small';
  const own = (tone: string) => ({
    'data-testid': 'run-timeline-mark',
    'data-mark-kind': mark.kind,
    'data-timeline-key': mark.key,
    tabIndex: -1,
    className: cn(base, tone, MARK_FOCUS),
  });
  if (mark.kind === 'send_back') {
    return (
      <li {...own('text-run-awaiting')}>
        <Undo2Icon aria-hidden="true" className="size-4 shrink-0" />
        <span>
          Sent back {mark.number}
          {mark.limit === null ? '' : ` of ${mark.limit}`}
        </span>
      </li>
    );
  }
  if (mark.kind === 'checkpoint') {
    return (
      <li
        data-testid="run-checkpoint-item"
        data-timeline-key={mark.key}
        tabIndex={-1}
        className={cn(base, 'text-text', MARK_FOCUS)}
      >
        <FlagIcon aria-hidden="true" className="size-4 shrink-0" />
        <span>Checkpoint</span> <span className="font-mono text-code break-all">{mark.id}</span>{' '}
        {mark.state === 'waiting' ? (
          <StatusPill status="awaiting">Waiting for you</StatusPill>
        ) : mark.state === 'passed' ? (
          <span className="text-text-muted">Passed: you continued</span>
        ) : mark.state === 'not_reached' ? (
          <span className="text-text-muted">Not reached</span>
        ) : (
          <span className="text-text-muted">Not reached yet</span>
        )}
        {mark.comment ? (
          <span className="basis-full text-text-muted">
            You wrote:{' '}
            <span
              data-testid="run-checkpoint-comment"
              className="break-words whitespace-pre-wrap text-text"
            >
              {mark.comment}
            </span>
          </span>
        ) : null}
      </li>
    );
  }
  if (mark.kind === 'question') {
    return (
      <li {...own('text-run-awaiting')}>
        <MessageCircleQuestionMarkIcon aria-hidden="true" className="size-4 shrink-0" />
        <span className="font-medium">Question</span>
        <When at={mark.at} />
        <span data-testid="run-question-text" className={cn(TEXT, 'basis-full')}>
          {mark.text}
        </span>
        {mark.options ? (
          <Options options={mark.options} recommendation={mark.recommendation} />
        ) : null}
      </li>
    );
  }
  if (mark.kind === 'answer') {
    return (
      <li {...own('text-brand')}>
        <MessageSquareIcon aria-hidden="true" className="size-4 shrink-0" />
        <span className="font-medium">Your answer</span>
        <When at={mark.at} />
        <span data-testid="run-answer-text" className={cn(TEXT, 'basis-full')}>
          {mark.text}
        </span>
      </li>
    );
  }
  if (mark.kind === 'resumed') {
    return (
      <li {...own('text-text')}>
        <PlayIcon aria-hidden="true" className="size-4 shrink-0" />
        <span className="font-medium">Resumed after the usage limit</span>
        <When at={mark.at} />
        {mark.step === null ? null : (
          <span className="text-text-muted">Run step {mark.step} went on where it stopped.</span>
        )}
        <span className="basis-full text-text-muted">
          You wrote: <span className={TEXT}>{mark.text}</span>
        </span>
      </li>
    );
  }
  if (mark.kind === 'part_end') {
    const { end } = mark;
    const reason = end.failureCode ? FAILURE_MESSAGE[end.failureCode] : undefined;
    return (
      <li {...own('text-text-muted')}>
        <FlagTriangleRightIcon aria-hidden="true" className="size-4 shrink-0" />
        <span className="font-medium">
          {mark.part === 0 ? 'The first part' : `Follow-up ${mark.part}`} ended:{' '}
          {RUN_STATE_VIEW[end.state].label}
          {end.delivery ? ` · ${DELIVERY_WORDS[end.delivery]}` : null}
        </span>
        <When at={mark.at} />
        {reason ? <span className="basis-full">{reason}</span> : null}
        {mark.text ? (
          <span className="basis-full font-mono text-code break-words whitespace-pre-wrap">
            {mark.text}
          </span>
        ) : null}
      </li>
    );
  }
  return (
    <li {...own('text-brand')}>
      <CornerDownRightIcon aria-hidden="true" className="size-4 shrink-0" />
      <span className="font-medium">
        Follow-up {mark.number}
        {mark.bringUp ? ' (bring up to date)' : ''}
        {mark.prepared ? ` · prepared from ${mark.prepared}` : ''}
      </span>{' '}
      <When at={mark.at} />{' '}
      {mark.text ? (
        <span data-testid="run-follow-up-text" className={TEXT}>
          {mark.text}
        </span>
      ) : mark.bringUp ? (
        <span className="basis-full text-text-muted">No note.</span>
      ) : null}
      {mark.mergedCommit ? (
        <span className="basis-full text-text-muted">
          Merged the integration branch commit{' '}
          <code className="font-mono text-code" title={mark.mergedCommit}>
            {mark.mergedCommit.slice(0, 7)}
          </code>
          .
        </span>
      ) : null}
      {mark.findingsHanded === null ? null : (
        <span className="basis-full text-text-muted">
          Carried the {mark.findingsHanded} open{' '}
          {mark.findingsHanded === 1 ? 'finding' : 'findings'} of the review.
        </span>
      )}
    </li>
  );
}
