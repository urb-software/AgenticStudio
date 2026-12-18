import { Inject, Injectable } from '@nestjs/common';
import type { ReachableProjects } from '../../../domain/value-objects/reachable-projects.js';
import { runView, type RunView } from '../../run-view.js';
import {
  PREPARED_FOLLOW_UP_REPOSITORY,
  type PreparedFollowUpRepository,
} from '../../../domain/repositories/prepared-follow-up-repository.js';
import { RUN_REPOSITORY, type RunRepository } from '../../../domain/repositories/run-repository.js';

export interface ListRunsInput {
  /** The Projects the caller reaches; the list is limited to them in the query. */
  reachableProjects: ReachableProjects;
  /** Only the Runs started from the Issue of this number. */
  issue?: number;
}

export type ListRunsResult = RunView[];

@Injectable()
export class ListRunsHandler {
  constructor(
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    @Inject(PREPARED_FOLLOW_UP_REPOSITORY)
    private readonly preparedFollowUps: PreparedFollowUpRepository,
  ) {}

  async execute(input: ListRunsInput): Promise<ListRunsResult> {
    const limit = input.reachableProjects;
    const runs = await this.runs.listNewestFirst({
      ...(input.issue === undefined ? {} : { issueNumber: input.issue }),
      ...(limit === null ? {} : { projectIds: limit }),
    });
    const prepared = await this.preparedFollowUps.findRunIdsAmong(runs.map((run) => run.id));
    // One query for every Run of the list.
    const usage = await this.runs.usageTotals(runs.map((run) => run.id));
    return runs.map((run) =>
      runView(run, { preparedFollowUp: prepared.has(run.id), usage: usage.get(run.id) }),
    );
  }
}
