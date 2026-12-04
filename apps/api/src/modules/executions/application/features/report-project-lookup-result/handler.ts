import { Inject, Injectable } from '@nestjs/common';
import type { ProjectLookup } from '../../../domain/entities/project-lookup.js';
import {
  LookupKindMismatchError,
  LookupNotFoundError,
  LookupNotHeldError,
} from '../../../domain/errors/lookup-errors.js';
import {
  PROJECT_LOOKUP_REPOSITORY,
  type ProjectLookupRepository,
} from '../../../domain/repositories/project-lookup-repository.js';
import { GitHubRepository } from '../../../domain/value-objects/git-hub-repository.js';
import {
  IssueDetails,
  type IssueDetailsData,
} from '../../../domain/value-objects/issue-details.js';
import { IssueList } from '../../../domain/value-objects/issue-list.js';
import type { IssueSummary } from '../../../domain/value-objects/issue-summary.js';
import { LogRedaction } from '../../../domain/value-objects/log-redaction.js';
import type { LookupAnswerOutcome } from '../../../domain/value-objects/lookup-answer-outcome.js';
import { LookupFailure } from '../../../domain/value-objects/lookup-failure.js';
import type { LookupFailureCode } from '../../../domain/value-objects/lookup-failure-code.js';
import { CLOCK, type Clock } from '../../ports/clock.js';
import { MERGE_SETTINGS, type MergeSettings } from '../../ports/merge-settings.js';

/** What the worker answered; the entry point has checked it against the worker protocol. */
export type ProjectLookupAnswer =
  | { ok: true; workerId: string; kind: 'issue_list'; result: { issues: IssueSummary[] } }
  | { ok: true; workerId: string; kind: 'issue'; result: IssueDetailsData }
  | {
      ok: false;
      workerId: string;
      code: LookupFailureCode;
      error: string;
      retryAfterSeconds?: number;
    };

export interface ReportProjectLookupResultInput {
  lookupId: string;
  answer: ProjectLookupAnswer;
}

export type ReportProjectLookupResultResult = void;

const NOT_OF_REPOSITORY =
  'The Issue could not be read: the answer is not an Issue of this repository.';

/**
 * Text of Issues is untrusted: it is redacted with the log rules and bounded again before it is
 * stored, and an Issue whose link is not its page in the Project's repository is not kept. Throws
 * {@link LookupNotFoundError}, {@link LookupNotHeldError} or {@link LookupKindMismatchError}.
 */
@Injectable()
export class ReportProjectLookupResultHandler {
  constructor(
    @Inject(PROJECT_LOOKUP_REPOSITORY) private readonly lookups: ProjectLookupRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(MERGE_SETTINGS) private readonly settings: MergeSettings,
  ) {}

  async execute(input: ReportProjectLookupResultInput): Promise<ReportProjectLookupResultResult> {
    const { lookupId, answer } = input;
    const found = await this.lookups.findById(lookupId);
    if (found === null) throw new LookupNotFoundError();
    if (answer.ok && answer.kind !== found.kind) throw new LookupKindMismatchError();
    const now = this.clock.now();
    const outcome = await this.lookups.change(lookupId, (lookup) =>
      answer.ok ? this.complete(lookup, answer, now) : fail(lookup, answer, now),
    );
    if (outcome === null) throw new LookupNotFoundError();
    if (outcome === 'not_held') throw new LookupNotHeldError();
  }

  private complete(
    lookup: ProjectLookup,
    answer: Extract<ProjectLookupAnswer, { ok: true }>,
    now: Date,
  ): LookupAnswerOutcome {
    const redaction = LogRedaction.NONE;
    if (answer.kind === 'issue_list') {
      return lookup.complete(
        answer.workerId,
        { kind: 'issue_list', issues: IssueList.load(answer.result.issues, redaction).issues },
        now,
      );
    }
    const repository = GitHubRepository.fromRemote(lookup.remoteUrl, {
      allowFileRemotes: this.settings.allowFileRemotes,
    });
    const issue =
      repository === null || answer.result.number !== lookup.number
        ? null
        : IssueDetails.load(answer.result, repository, redaction);
    if (issue === null) return lookup.fail(answer.workerId, NOT_OF_REPOSITORY, null, now);
    return lookup.complete(answer.workerId, { kind: 'issue', issue: issue.data }, now);
  }
}

function fail(
  lookup: ProjectLookup,
  answer: Extract<ProjectLookupAnswer, { ok: false }>,
  now: Date,
): LookupAnswerOutcome {
  const failure = LookupFailure.of(
    { code: answer.code, error: answer.error, retryAfterSeconds: answer.retryAfterSeconds },
    LogRedaction.NONE,
  );
  return lookup.fail(answer.workerId, failure.error, failure.retryDelaySeconds, now);
}
