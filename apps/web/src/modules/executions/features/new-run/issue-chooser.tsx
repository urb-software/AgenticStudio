'use client';

import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { ApiError } from '../../../../platform/api';
import {
  useProjectIssue,
  useProjectIssues,
  useReadProjectIssueAgain,
  useReadProjectIssuesAgain,
} from '../../api/runs-queries';
import { issueNumberOf } from '../../components/issue-number';
import type { IssueCommentOutput } from '../../components/issue-comments-text';
import { useDebouncedValue } from '../../components/use-debounced-value';

/** The Issue the operator chose: what the Task is filled with, and what the Run will record. */
export type ChosenIssue = {
  number: number;
  title: string;
  /** The title, a blank line and the text; what fills the Task. */
  text: string;
  /** The text was longer than the Task allows and was cut. */
  bodyCut: boolean;
  /** The comments of the Issue, oldest first; none is added unless the operator ticks it. */
  comments: readonly IssueCommentOutput[];
  /** Older comments exist that were not listed. */
  commentsCut: boolean;
  /** Why the comments could not be read; the Issue itself was. */
  commentsFailed?: { reason: string };
};

const SEARCH_DEBOUNCE_MS = 400;

/** What a failed read says: the API's reason, or a plain sentence when no answer came. */
function readError(error: unknown): string {
  return error instanceof ApiError && error.problem?.detail
    ? error.problem.detail
    : "Couldn't read the Issues.";
}

type IssueChooserProps = {
  projectId: string;
  /** Counts the openings of the dialog; each has its own reads. */
  opening: number;
  onChoose: (issue: ChosenIssue) => void;
};

/**
 * Chooses an open Issue of the Project's GitHub repository: the newest first, a search by title,
 * or one by its number. What an Issue holds is untrusted and shown as React text only: no
 * Markdown, no HTML, no link made from it.
 */
export function IssueChooser({ projectId, opening, onChoose }: IssueChooserProps) {
  const id = useId();
  const SEARCH_ID = `${id}-search`;
  const NUMBER_ID = `${id}-number`;
  const NUMBER_ERROR_ID = `${id}-number-error`;
  const [search, setSearch] = useState('');
  const query = useDebouncedValue(search.trim(), SEARCH_DEBOUNCE_MS);
  const list = useProjectIssues(projectId, query, opening, true);
  const [numberText, setNumberText] = useState('');
  const [numberError, setNumberError] = useState<string | null>(null);
  const [asked, setAsked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const one = useProjectIssue(projectId, asked, opening, attempt);
  const readIssueAgain = useReadProjectIssueAgain(projectId);
  const readIssuesAgain = useReadProjectIssuesAgain(projectId);

  const answer = one.data;
  // Each ready answer is handed over once; the dialog then closes the chooser.
  const handed = useRef<unknown>(null);
  useEffect(() => {
    if (asked === null || answer?.state !== 'ready' || !answer.issue) return;
    if (handed.current === answer) return;
    handed.current = answer;
    const { number, title, body, bodyCut, comments, commentsCut, commentsFailed } = answer.issue;
    const text = body === '' ? title : [title, body].join(String.fromCharCode(10, 10));
    onChoose({
      number,
      title,
      text,
      bodyCut,
      comments,
      commentsCut,
      ...(commentsFailed === undefined ? {} : { commentsFailed }),
    });
  }, [asked, answer, onChoose]);

  function ask(number: number) {
    setNumberError(null);
    setAttempt((count) => count + 1);
    setAsked(number);
  }

  // Asking again after a failure first tells the API not to show the failure again.
  async function askAgain(number: number) {
    await readIssueAgain.mutateAsync(number).catch(() => undefined);
    ask(number);
  }

  async function readAgain() {
    await readIssuesAgain.mutateAsync(query).catch(() => undefined);
    void list.refetch();
  }

  function chooseByNumber() {
    const number = issueNumberOf(numberText);
    if (number === null) {
      setNumberError("Enter the Issue's number, a whole number from 1.");
      return;
    }
    ask(number);
  }

  // The number field sits inside the dialog's form: Enter there asks for the Issue, never starts the run.
  function onNumberKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    chooseByNumber();
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') event.preventDefault();
  }

  const reading = asked !== null && (one.isPending || answer?.state === 'loading');
  const readFailure =
    asked !== null && !reading
      ? one.isError
        ? readError(one.error)
        : answer?.state === 'failed'
          ? (answer.reason ?? "Couldn't read the Issue.")
          : null
      : null;

  let body;
  if (list.isPending || list.data?.state === 'loading') {
    body = (
      <p role="status" className="m-0 text-code text-text-muted">
        Reading the Issues from GitHub…
      </p>
    );
  } else if (list.isError || list.data?.state === 'failed') {
    body = (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="m-0 text-code break-words text-run-failed">
          {list.isError
            ? readError(list.error)
            : (list.data?.reason ?? "Couldn't read the Issues.")}
        </p>
        <p className="m-0 text-code text-text-muted">You can still type the Task by hand.</p>
        <Button type="button" size="sm" onClick={() => void readAgain()}>
          Try again
        </Button>
      </div>
    );
  } else if (list.data.issues.length === 0) {
    body = (
      <p role="status" className="m-0 text-code text-text-muted">
        {query === '' ? 'No open Issues.' : 'No open Issues have that in the title.'}
      </p>
    );
  } else {
    body = (
      <ul
        aria-label="Open Issues"
        className="m-0 flex max-h-64 list-none flex-col gap-1 overflow-y-auto p-0"
      >
        {list.data.issues.map((issue) => (
          <li key={issue.number}>
            <button
              type="button"
              onClick={() => ask(issue.number)}
              className="flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-md border border-border px-3 py-2 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11"
            >
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 font-mono text-code text-text-muted">
                  #{issue.number}
                </span>{' '}
                <span className="min-w-0 text-body break-words">{issue.title}</span>
              </span>
              {issue.labels.length > 0 ? (
                <span className="flex flex-wrap gap-1.5 text-caption text-text-dim">
                  {issue.labels.map((label, index) => (
                    <span
                      key={`${index}-${label}`}
                      className="rounded-sm border border-border px-1.5 break-all"
                    >
                      {label}
                    </span>
                  ))}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg-subtle p-3">
      <p className="m-0 text-code text-text-muted">
        The open Issues of this repository, newest first. Choosing one fills the Task; you can edit
        it before the run starts.
      </p>
      <div className="flex flex-col">
        <Label htmlFor={SEARCH_ID} className="mb-1.5">
          Search by title
        </Label>
        <p id={`${SEARCH_ID}-hint`} className="mt-0 mb-1.5 text-caption text-text-dim">
          Searches the newest 500 open Issues. Use the number to find an older one.
        </p>
        <Input
          id={SEARCH_ID}
          type="search"
          autoComplete="off"
          maxLength={256}
          aria-describedby={`${SEARCH_ID}-hint`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={onSearchKey}
        />
      </div>
      <div aria-busy={list.isPending || list.data?.state === 'loading'}>{body}</div>
      <div className="flex flex-col">
        <Label htmlFor={NUMBER_ID} className="mb-1.5">
          Or an Issue by its number
        </Label>
        <div className="flex gap-2">
          <Input
            id={NUMBER_ID}
            inputMode="numeric"
            autoComplete="off"
            placeholder="123"
            value={numberText}
            aria-invalid={numberError ? true : undefined}
            aria-describedby={numberError ? NUMBER_ERROR_ID : undefined}
            onChange={(event) => {
              setNumberText(event.target.value);
              setNumberError(null);
            }}
            onKeyDown={onNumberKey}
          />
          <Button type="button" onClick={chooseByNumber} disabled={reading}>
            Use Issue
          </Button>
        </div>
        {numberError ? (
          <p id={NUMBER_ERROR_ID} role="alert" className="mt-1.5 mb-0 text-code text-run-failed">
            {numberError}
          </p>
        ) : null}
      </div>
      {reading ? (
        <p role="status" className="m-0 text-code text-text-muted">
          Reading Issue #{asked}…
        </p>
      ) : null}
      {readFailure ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="m-0 text-code break-words text-run-failed">
            Issue #{asked}: {readFailure}
          </p>
          <Button type="button" size="sm" onClick={() => void askAgain(asked!)}>
            Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}
