'use client';

import { MessageSquarePlusIcon, SendIcon } from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { Banner } from '@/shared/components/banner';
import { TextField } from '@/shared/components/text-field';
import { formatExactTime } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { ApiError, type RunOutput } from '../../../../platform/api';
import { useFollowUpRun } from '../../api/runs-queries';
import { FOLLOW_UP_MAX_LENGTH } from '../../components/follow-up-limits';

type Refusal = NonNullable<NonNullable<RunOutput['followUp']>['reason']>;

/**
 * Why the Run cannot take a Follow-up, in plain words, and whether the operator should start a
 * new run instead ("Run again") rather than wait.
 */
function refusalText(run: RunOutput, reason: Refusal): { text: string; runAgain: boolean } {
  switch (reason) {
    case 'pull_request_merged':
      return {
        text: 'The pull request was merged on GitHub, so there is nothing left to update.',
        runAgain: true,
      };
    case 'pull_request_closed':
      return {
        text: 'The pull request was closed on GitHub. If you reopen it there, refresh its state and the Follow-up is possible again.',
        runAgain: true,
      };
    case 'pull_request_missing':
      return {
        text: 'The pull request or its run branch was not found on GitHub: it may be gone, or the Agent account cannot see it.',
        runAgain: true,
      };
    case 'working_copy_removed':
      return {
        text: 'The working copy was removed on the agent worker, so the run can no longer be continued. Its conversation, log, changes and pull request link stay here.',
        runAgain: true,
      };
    case 'no_session':
      return { text: 'The run has no agent session to continue.', runAgain: true };
    case 'step_total_reached':
      return {
        text: `The run has used all ${run.limits.maxTotalSteps} run steps it may take in total.`,
        runAgain: true,
      };
    case 'provider_unavailable':
      return {
        text: "The run's provider is unavailable on the agent worker. Send the Follow-up once it is available again.",
        runAgain: false,
      };
    case 'worker_unavailable':
      return {
        text: "The agent worker that holds the run's working copy is not connected. Send the Follow-up once it is back.",
        runAgain: false,
      };
    case 'follow_up_queued':
      return { text: 'A Follow-up is already queued for this run.', runAgain: false };
    case 'not_finished':
      return {
        text: 'The run is still working or waiting for you. Send a Follow-up once it has finished.',
        runAgain: false,
      };
  }
}

/**
 * "Open to Follow-ups until <date>": when the Run's working copy and agent session are kept
 * until, moved by activity on the Run. Instead, "Removal pending" when the date has passed or
 * the per-Project limit removes the Run. Nothing when the page has neither.
 */
function OpenUntil({ followUp }: { followUp: NonNullable<RunOutput['followUp']> }) {
  const { openUntil } = followUp;
  if (followUp.removalPending) {
    return (
      <p className="m-0 text-small text-text-muted">
        Removal pending: the agent worker removes the working copy at its next sweep, within the
        hour. After that the run can no longer be continued.
      </p>
    );
  }
  if (openUntil === undefined) return null;
  return (
    <p className="m-0 text-small text-text-muted">
      Open to Follow-ups until{' '}
      <time dateTime={openUntil}>{formatExactTime(new Date(openUntil))}</time>. Activity on the run
      moves the date.
    </p>
  );
}

/**
 * What the review that did not pass leaves open, as the Run page has it: the findings of the last
 * review Phase that asked for changes, and whether it wrote a report. `null` when there is neither
 * (the Run's review passed, it was started with an agent, or the review said nothing).
 */
function openReview(run: RunOutput): { count: number; hasReport: boolean } | null {
  if (!run.reviewNotPassed) return null;
  const review = run.phases?.findLast((phase) => phase.verdict === 'changes_requested');
  if (review === undefined) return null;
  const count = review.findings.length;
  const hasReport = (review.summary ?? '').trim() !== '';
  return count === 0 && !hasReport ? null : { count, hasReport };
}

/** A server field error (422 `errors[]`) for the field at `path`; the text takes any other. */
function fieldError(error: unknown, path: 'text' | 'includeOpenFindings'): string | undefined {
  if (!(error instanceof ApiError) || error.status !== 422) return undefined;
  const errors = error.problem?.errors ?? [];
  const named = errors.find((entry) => entry.path === path);
  if (path === 'includeOpenFindings') return named?.message;
  const other = errors.find((entry) => entry.path !== 'includeOpenFindings');
  return (named ?? other)?.message ?? (errors.length === 0 ? error.problem?.detail : undefined);
}

export function RunFollowUp({
  run,
  followUp,
}: {
  run: RunOutput;
  followUp: NonNullable<RunOutput['followUp']>;
}) {
  const titleId = useId();
  if (!followUp.allowed) {
    const { text, runAgain } = refusalText(run, followUp.reason ?? 'not_finished');
    return (
      <section
        aria-labelledby={titleId}
        data-slot="run-follow-up"
        className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4"
      >
        <h2 id={titleId} className="m-0 flex items-center gap-2 text-body font-semibold text-text">
          <MessageSquarePlusIcon aria-hidden="true" className="size-4" />
          Follow-up not possible
        </h2>
        <p className="m-0 text-small text-text-muted">
          {text}
          {runAgain ? ' Use “Run again” to start a new run with the same Task.' : null}
        </p>
        <OpenUntil followUp={followUp} />
      </section>
    );
  }
  return <FollowUpForm run={run} titleId={titleId} followUp={followUp} />;
}

function FollowUpForm({
  run,
  titleId,
  followUp,
}: {
  run: RunOutput;
  titleId: string;
  followUp: NonNullable<RunOutput['followUp']>;
}) {
  const [text, setText] = useState('');
  // Ticked by default: the findings are what a Follow-up to such a Run is most often about.
  const [withFindings, setWithFindings] = useState(true);
  const open = openReview(run);
  const [localError, setLocalError] = useState<string | undefined>();
  const send = useFollowUpRun(run.id);
  // Another Run's page reuses this form: nothing typed or refused for one Run carries over.
  const [formRun, setFormRun] = useState(run.id);
  if (formRun !== run.id) {
    setFormRun(run.id);
    setText('');
    setWithFindings(true);
    setLocalError(undefined);
  }
  const { reset } = send;
  useEffect(() => reset(), [run.id, reset]);
  const error = localError ?? fieldError(send.error, 'text');
  const findingsError = fieldError(send.error, 'includeOpenFindings');
  const findingsErrorId = useId();
  const refused =
    send.error instanceof ApiError && send.error.status !== 422 ? send.error : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = text.trim();
    const carries = open !== null && withFindings;
    if (trimmed === '' && !carries) {
      setLocalError('Enter a Follow-up.');
      return;
    }
    if (trimmed.length > FOLLOW_UP_MAX_LENGTH) {
      setLocalError(`Use at most ${FOLLOW_UP_MAX_LENGTH} characters.`);
      return;
    }
    setLocalError(undefined);
    send.mutate(
      open === null ? { text: trimmed } : { text: trimmed, includeOpenFindings: carries },
    );
  }

  return (
    <section
      aria-labelledby={titleId}
      data-slot="run-follow-up"
      className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <h2 id={titleId} className="m-0 flex items-center gap-2 text-body font-semibold text-text">
        <MessageSquarePlusIcon aria-hidden="true" className="size-4" />
        Send a Follow-up
      </h2>
      <p className="m-0 text-small text-text-muted">
        The same agent continues its session in the same working copy, with what it already knows,
        and updates the same pull request.
      </p>
      <OpenUntil followUp={followUp} />
      {refused ? (
        <Banner tone="danger" title={refused.problem?.title ?? 'Could not send the Follow-up.'}>
          {refused.problem?.detail ?? 'Try again.'}
        </Banner>
      ) : null}
      <form onSubmit={submit} className="flex min-w-0 flex-col gap-3" noValidate>
        <TextField
          multiline
          label="Follow-up"
          help="What the agent should do next. At most 10 000 characters."
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setLocalError(undefined);
          }}
          error={error}
          disabled={send.isPending}
          rows={3}
        />
        {open === null ? null : (
          <label className="flex min-h-9 min-w-0 cursor-pointer items-start gap-2.5 py-1 text-small">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-brand"
              checked={withFindings}
              disabled={send.isPending}
              aria-describedby={findingsError === undefined ? undefined : findingsErrorId}
              onChange={(event) => {
                setWithFindings(event.target.checked);
                setLocalError(undefined);
              }}
            />
            <span className="min-w-0">
              <span className="font-medium text-text">
                {open.count === 0
                  ? 'Include the review’s report'
                  : 'Include the open findings of the review'}
              </span>
              <span className="block text-text-muted">
                {open.count === 0
                  ? 'The review found nothing in particular; its report goes to the work Phase as text from the reviewer, beside your text. The text may stay empty.'
                  : `${open.count} open ${open.count === 1 ? 'finding' : 'findings'}${open.hasReport ? ', with the review’s report' : ''}. They go to the work Phase as text from the reviewer, beside your text; the text may stay empty.`}
              </span>
              {findingsError === undefined ? null : (
                <span id={findingsErrorId} className="text-danger block">
                  {findingsError}
                </span>
              )}
            </span>
          </label>
        )}
        <div>
          <Button
            type="submit"
            variant="primary"
            icon={SendIcon}
            loading={send.isPending}
            disabled={send.isPending}
          >
            Send Follow-up
          </Button>
        </div>
      </form>
    </section>
  );
}
