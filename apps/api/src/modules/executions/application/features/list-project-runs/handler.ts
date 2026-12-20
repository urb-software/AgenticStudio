import { Inject, Injectable } from '@nestjs/common';
import {
  PROJECT_DIRECTORY,
  type ProjectDirectory,
  PROJECT_REPOSITORIES,
  type ProjectRepositories,
} from '../../../../projects/contracts/index.js';
import { ProjectReach } from '../../../domain/value-objects/project-reach.js';
import type { ReachableProjects } from '../../../domain/value-objects/reachable-projects.js';
import { runView, type RunView } from '../../run-view.js';
import {
  DefinitionsProjectRunError,
  RunProjectNotFoundError,
} from '../../../domain/errors/run-errors.js';
import {
  PREPARED_FOLLOW_UP_REPOSITORY,
  type PreparedFollowUpRepository,
} from '../../../domain/repositories/prepared-follow-up-repository.js';
import { RUN_REPOSITORY, type RunRepository } from '../../../domain/repositories/run-repository.js';

export interface ListProjectRunsInput {
  /** A Project outside it answers like an unknown one. */
  reachableProjects: ReachableProjects;
  projectId: string;
  /** Only the Runs started from the Issue of this number. */
  issue?: number;
}

export type ListProjectRunsResult = RunView[];

/**
 * Throws {@link RunProjectNotFoundError} for an unknown project, {@link DefinitionsProjectRunError}
 * for the definitions Repository.
 */
@Injectable()
export class ListProjectRunsHandler {
  constructor(
    @Inject(PROJECT_DIRECTORY) private readonly projectDirectory: ProjectDirectory,
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    @Inject(PROJECT_REPOSITORIES) private readonly projectRepositories: ProjectRepositories,
    @Inject(PREPARED_FOLLOW_UP_REPOSITORY)
    private readonly preparedFollowUps: PreparedFollowUpRepository,
  ) {}

  async execute(input: ListProjectRunsInput): Promise<ListProjectRunsResult> {
    if (!ProjectReach.of(input.reachableProjects).allows(input.projectId))
      throw new RunProjectNotFoundError();
    if ((await this.projectDirectory.kindOf(input.projectId)) === 'definitions') {
      throw new DefinitionsProjectRunError();
    }
    const startPoint = await this.projectRepositories.startPointFor(input.projectId);
    if (startPoint.status === 'project_not_found') throw new RunProjectNotFoundError();
    const runs = await this.runs.listByProjectNewestFirst(
      input.projectId,
      input.issue === undefined ? {} : { issueNumber: input.issue },
    );
    const prepared = await this.preparedFollowUps.findRunIdsAmong(runs.map((run) => run.id));
    const usage = await this.runs.usageTotals(runs.map((run) => run.id));
    return runs.map((run) =>
      runView(run, { preparedFollowUp: prepared.has(run.id), usage: usage.get(run.id) }),
    );
  }
}
