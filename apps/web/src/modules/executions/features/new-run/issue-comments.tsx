'use client';

import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { formatExactTime } from '@/shared/lib/relative-time';
import {
  commentPreview,
  type IssueCommentOutput,
  TASK_MAX_LENGTH,
} from '../../components/issue-comments-text';

type IssueCommentsProps = {
  comments: readonly IssueCommentOutput[];
  /** Older comments exist that were not read or listed. */
  commentsCut: boolean;
  /** Why the comments could not be read; the Issue itself was. */
  commentsFailed?: { reason: string } | undefined;
  /** The ids of the comments added to the Task. */
  ticked: ReadonlySet<string>;
  /** Whether adding the comment keeps the Task within its limit. */
  fits: (comment: IssueCommentOutput) => boolean;
  disabled: boolean;
  onToggle: (comment: IssueCommentOutput, checked: boolean) => void;
  /** Said when a comment's part of the Task was edited and so could not be taken out. */
  notice?: string | undefined;
};

function CommentRow({
  comment,
  checked,
  blocked,
  disabled,
  onToggle,
}: {
  comment: IssueCommentOutput;
  checked: boolean;
  blocked: boolean;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <li
      data-slot="issue-comment"
      className="flex min-w-0 items-start gap-2.5 border-t border-border py-2.5 first:border-t-0"
    >
      <input
        type="checkbox"
        className="mt-1 size-4 shrink-0 accent-brand pointer-coarse:size-5"
        checked={checked}
        disabled={disabled || blocked}
        aria-label={`Add the comment by ${comment.author} of ${comment.createdAt.slice(0, 10)}`}
        aria-describedby={blocked ? `${id}-blocked` : `${id}-body`}
        onChange={(event) => onToggle(event.target.checked)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="m-0 text-small font-medium break-words text-text">
          <span className="font-mono">{comment.author}</span>
          <time
            dateTime={comment.createdAt}
            className="ml-2 text-caption font-normal text-text-dim tabular-nums"
          >
            {formatExactTime(new Date(comment.createdAt))}
          </time>
        </p>
        <div id={`${id}-body`} className="flex min-w-0 flex-col gap-1.5">
          {open ? (
            <p
              id={`${id}-text`}
              className="m-0 max-h-64 overflow-y-auto font-mono text-code break-words whitespace-pre-wrap text-text"
            >
              {comment.body.trim() === '' ? '(no text)' : comment.body}
            </p>
          ) : (
            <p className="m-0 font-mono text-code break-words text-text-muted">
              {commentPreview(comment)}
            </p>
          )}
          {open && comment.bodyCut ? (
            <p className="m-0 text-caption text-text-muted">
              The comment was cut to its size limit.
            </p>
          ) : null}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? `${id}-text` : undefined}
            onClick={() => setOpen((now) => !now)}
            className="inline-flex w-fit cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent p-0 text-caption text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11"
          >
            {open ? (
              <ChevronDownIcon aria-hidden="true" className="size-3.5" />
            ) : (
              <ChevronRightIcon aria-hidden="true" className="size-3.5" />
            )}
            {open ? 'Show less' : 'Show the whole comment'}
          </button>
        </div>
        {blocked ? (
          <p id={`${id}-blocked`} className="m-0 text-caption text-text-muted">
            Adding this comment would make the Task longer than {TASK_MAX_LENGTH} characters.
            Shorten the Task to add it.
          </p>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The comments of the chosen Issue, collapsed, none ticked. A ticked comment is added to the Task
 * (the dialog does that). Everything a comment holds is untrusted and shown as React text only:
 * no Markdown, no HTML, no link made from it.
 */
export function IssueComments({
  comments,
  commentsCut,
  commentsFailed,
  ticked,
  fits,
  disabled,
  onToggle,
  notice,
}: IssueCommentsProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-testid="issue-comments"
      className="flex flex-col gap-2 rounded-lg border border-border bg-bg-subtle p-3"
    >
      <h3 id={headingId} className="m-0 text-small font-medium text-text">
        Comments of the Issue
      </h3>
      {commentsFailed ? (
        <p role="alert" className="m-0 text-code break-words text-run-failed">
          The comments of this Issue could not be read: {commentsFailed.reason} You can still start
          the run from the Issue&apos;s text.
        </p>
      ) : comments.length === 0 ? (
        <p role="status" className="m-0 text-code text-text-muted">
          This Issue has no comments to add.
        </p>
      ) : (
        <>
          <p className="m-0 text-code text-text-muted">
            None is added unless you tick it. A ticked comment is added to the Task below the
            Issue&apos;s text, quoted as data; you can edit the Task as you like.
          </p>
          <ul aria-label="Comments" className="m-0 flex list-none flex-col p-0">
            {comments.map((comment) => {
              const checked = ticked.has(comment.id);
              return (
                <CommentRow
                  key={comment.id}
                  comment={comment}
                  checked={checked}
                  blocked={!checked && !fits(comment)}
                  disabled={disabled}
                  onToggle={(next) => onToggle(comment, next)}
                />
              );
            })}
          </ul>
          {commentsCut ? (
            <p role="status" className="m-0 text-caption text-text-muted">
              Older comments are not listed: only the newest comments of the Issue are read.
            </p>
          ) : null}
        </>
      )}
      {notice ? (
        <p role="status" className="m-0 text-code break-words text-text-muted">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
