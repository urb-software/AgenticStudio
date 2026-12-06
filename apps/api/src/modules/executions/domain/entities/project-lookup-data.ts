import type { IssueDetailsData } from '../value-objects/issue-details.js';
import type { IssueSummary } from '../value-objects/issue-summary.js';
import type { LookupStatus } from '../value-objects/lookup-status.js';
import type { ProjectLookupKind } from '../value-objects/project-lookup-kind.js';

/** What a done Project lookup came to: the listed Issues, or one Issue. */
export type ProjectLookupResultData =
  | { kind: 'issue_list'; issues: readonly IssueSummary[] }
  | { kind: 'issue'; issue: IssueDetailsData };

/** A Project lookup's current values. */
export interface ProjectLookupData {
  readonly id: string;
  /** The Project it is about, by id. */
  readonly projectId: string;
  readonly kind: ProjectLookupKind;
  /** The remote the worker reads, as the Project had it when the lookup was asked; never a credential. */
  readonly remoteUrl: string;
  /** For `issue_list`: the trimmed search text, `null` for none. */
  readonly search: string | null;
  /** For `issue`: the Issue's number. */
  readonly number: number | null;
  readonly status: LookupStatus;
  readonly requestedAt: Date;
  /** The agent worker that holds it: set exactly while `claimed`, and kept when it is answered. */
  readonly claimedBy: string | null;
  readonly claimedAt: Date | null;
  /** A rate-limited lookup is not handed out before this time. */
  readonly retryAt: Date | null;
  readonly finishedAt: Date | null;
  /** The worker's words when it failed (redacted); also kept while a rate-limited one waits. */
  readonly error: string | null;
  readonly result: ProjectLookupResultData | null;
}
