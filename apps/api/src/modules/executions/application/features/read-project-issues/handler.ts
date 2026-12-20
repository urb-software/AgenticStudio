import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  PROJECT_DIRECTORY,
  PROJECT_REPOSITORIES,
  type ProjectDirectory,
  type ProjectRepositories,
} from '../../../../projects/contracts/index.js';
import { ProjectLookup } from '../../../domain/entities/project-lookup.js';
import {
  ProjectIssuesNotAvailableError,
  RunProjectNotFoundError,
} from '../../../domain/errors/run-errors.js';
import {
  PROJECT_LOOKUP_REPOSITORY,
  type ProjectLookupQuestion,
  type ProjectLookupRepository,
} from '../../../domain/repositories/project-lookup-repository.js';
import { GitHubRepository } from '../../../domain/value-objects/git-hub-repository.js';
import type { IssueDetailsData } from '../../../domain/value-objects/issue-details.js';
import type { IssueSummary } from '../../../domain/value-objects/issue-summary.js';
import { Lease } from '../../../domain/value-objects/lease.js';
import { ProjectLookupReuse } from '../../../domain/value-objects/project-lookup-reuse.js';
import { WorkerPresence } from '../../../domain/value-objects/worker-presence.js';
import { CLOCK, type Clock } from '../../ports/clock.js';
import { MERGE_SETTINGS, type MergeSettings } from '../../ports/merge-settings.js';
import { WORKER_LEASE, type WorkerLease } from '../../ports/worker-lease.js';
import { WORKER_STATUS_STORE, type WorkerStatusStore } from '../../ports/worker-status-store.js';

export type ReadProjectIssuesInput = (
  | { projectId: string; kind: 'issue_list'; search?: string }
  | { projectId: string; kind: 'issue'; number: number }
) & {
  /** An explicit retry: a failed answer is not shown again, a new read is asked for. */
  retry?: boolean;
};

/** `loading`: a worker has been asked; ask again in a moment. */
export type ReadProjectIssuesResult =
  | { state: 'loading' }
  | { state: 'failed'; reason: string }
  | { state: 'ready'; issues: readonly IssueSummary[] }
  | { state: 'ready'; issue: IssueDetailsData };

const NO_WORKER =
  'No agent worker is connected, so the Issues cannot be read now. Start the agent worker, or type the Task by hand.';

const NO_ANSWER = 'The agent worker could not read the Issues. Try again.';

/**
 * Reads a Project's open Issues through an agent worker, from the Project's own repository only:
 * the first read records a lookup and answers `loading`, a later one answers from it. Throws
 * {@link RunProjectNotFoundError} and {@link ProjectIssuesNotAvailableError}.
 */
@Injectable()
export class ReadProjectIssuesHandler {
  constructor(
    @Inject(PROJECT_DIRECTORY) private readonly projectDirectory: ProjectDirectory,
    @Inject(PROJECT_REPOSITORIES) private readonly projectRepositories: ProjectRepositories,
    @Inject(PROJECT_LOOKUP_REPOSITORY) private readonly lookups: ProjectLookupRepository,
    @Inject(WORKER_STATUS_STORE) private readonly statuses: WorkerStatusStore,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(WORKER_LEASE) private readonly lease: WorkerLease,
    @Inject(MERGE_SETTINGS) private readonly settings: MergeSettings,
  ) {}

  async execute(input: ReadProjectIssuesInput): Promise<ReadProjectIssuesResult> {
    const remoteUrl = await this.remoteOf(input.projectId);
    const question: ProjectLookupQuestion =
      input.kind === 'issue'
        ? { projectId: input.projectId, remoteUrl, kind: 'issue', number: input.number }
        : {
            projectId: input.projectId,
            remoteUrl,
            kind: 'issue_list',
            ...(searchOf(input.search) === undefined ? {} : { search: searchOf(input.search)! }),
          };
    const now = this.clock.now();
    const latest = await this.lookups.findLatest(question);
    const { decision } = ProjectLookupReuse.of(latest, now, input.retry === true);
    if (decision === 'wait') return { state: 'loading' };
    if (decision === 'show' && latest !== null) return viewOf(latest);
    const workers = WorkerPresence.of(this.statuses.latest(), Lease.ofSeconds(this.lease.seconds));
    if (!workers.isAnyConnected(now)) return { state: 'failed', reason: NO_WORKER };
    await this.lookups.add(
      ProjectLookup.request({
        id: randomUUID(),
        ...question,
        now,
      }),
    );
    return { state: 'loading' };
  }

  /** The Project's own remote, once it is known to be a GitHub repository. */
  private async remoteOf(projectId: string): Promise<string> {
    const kind = await this.projectDirectory.kindOf(projectId);
    if (kind === null) throw new RunProjectNotFoundError();
    if (kind === 'definitions') throw new ProjectIssuesNotAvailableError('definitions');
    const remote = await this.projectRepositories.remoteFor(projectId);
    if (remote.status === 'project_not_found') throw new RunProjectNotFoundError();
    if (remote.status === 'no_repository')
      throw new ProjectIssuesNotAvailableError('no_repository');
    const repository = GitHubRepository.fromRemote(remote.remoteUrl, {
      allowFileRemotes: this.settings.allowFileRemotes,
    });
    if (repository === null) throw new ProjectIssuesNotAvailableError('not_github');
    return remote.remoteUrl;
  }
}

/** The text to look for, trimmed; blank means no search. */
function searchOf(search: string | undefined): string | undefined {
  const trimmed = search?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

function viewOf(lookup: ProjectLookup): ReadProjectIssuesResult {
  if (lookup.status === 'done' && lookup.result !== null) {
    return lookup.result.kind === 'issue_list'
      ? { state: 'ready', issues: lookup.result.issues }
      : { state: 'ready', issue: lookup.result.issue };
  }
  return { state: 'failed', reason: lookup.error ?? NO_ANSWER };
}
