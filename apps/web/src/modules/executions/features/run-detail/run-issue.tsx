import { CircleDotIcon, ExternalLinkIcon } from 'lucide-react';
import type { RunOutput } from '../../../../platform/api';
import { isGitHubIssueUrl } from '../../components/github-links';

/**
 * The Issue the Run's Task was taken from, as it was when the Run started: "Issue #n · title" as
 * a link to its page on GitHub. The title is untrusted text, shown as React text only; an address
 * that is not an Issue page on github.com is not made a link.
 */
export function RunIssue({ issue }: { issue: NonNullable<RunOutput['issue']> }) {
  const label =
    issue.title === undefined
      ? `Issue #${issue.number}`
      : `Issue #${issue.number} · ${issue.title}`;
  const comments = issue.comments.count;
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5" data-testid="run-issue">
      <CircleDotIcon aria-hidden="true" className="size-3.5 shrink-0" />
      {isGitHubIssueUrl(issue.url) ? (
        <a
          href={issue.url}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex min-w-0 items-center gap-1 text-brand no-underline hover:underline"
        >
          <span className="min-w-0 break-words">{label}</span>
          <ExternalLinkIcon aria-hidden="true" className="size-3 shrink-0" />
          <span className="sr-only">(opens GitHub in a new tab)</span>
        </a>
      ) : (
        <span className="min-w-0 break-words">{label}</span>
      )}
      {comments > 0 ? (
        <span data-testid="run-issue-comments" className="min-w-0 break-words text-text-muted">
          · {comments} {comments === 1 ? 'comment' : 'comments'} of the Issue added (by{' '}
          {issue.comments.authors.join(', ')})
        </span>
      ) : null}
    </span>
  );
}
