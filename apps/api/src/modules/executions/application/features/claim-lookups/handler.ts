import { Inject, Injectable } from '@nestjs/common';
import { PROJECT_DIRECTORY, type ProjectDirectory } from '../../../../projects/contracts/index.js';
import { LookupHandOutRule } from '../../../domain/value-objects/lookup-hand-out-rule.js';
import type { ClaimedLookup } from '../../../domain/repositories/run-lookup-repository.js';
import {
  PROJECT_LOOKUP_REPOSITORY,
  type ClaimedProjectLookup,
  type ProjectLookupRepository,
} from '../../../domain/repositories/project-lookup-repository.js';
import {
  RUN_LOOKUP_REPOSITORY,
  type RunLookupRepository,
} from '../../../domain/repositories/run-lookup-repository.js';
import { CLOCK, type Clock } from '../../ports/clock.js';

export interface ClaimLookupsInput {
  workerId: string;
}

export interface ClaimLookupsResult {
  lookups: ClaimedLookup[];
  /** About a Project's Issues; together with `lookups` at most the claim maximum. */
  projectLookups: ClaimedProjectLookup[];
}

/**
 * A claim the worker never answered goes back to the queue after the lease. The definitions
 * Project's Runs and lookups are never handed out. Lookups about a Run come first, Project
 * lookups take the places left.
 */
@Injectable()
export class ClaimLookupsHandler {
  constructor(
    @Inject(PROJECT_DIRECTORY) private readonly projectDirectory: ProjectDirectory,
    @Inject(RUN_LOOKUP_REPOSITORY) private readonly lookups: RunLookupRepository,
    @Inject(PROJECT_LOOKUP_REPOSITORY) private readonly projectLookups: ProjectLookupRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(input: ClaimLookupsInput): Promise<ClaimLookupsResult> {
    // The hand-out is the store's one atomic step; the rule supplies its lease and limit.
    const excluded = await this.projectDirectory.definitionsProjectId();
    const rule = LookupHandOutRule.at(this.clock.now());
    const lookups = await this.lookups.claim(input.workerId, rule, excluded);
    const projectLookups =
      lookups.length >= rule.limit
        ? []
        : await this.projectLookups.claim(
            input.workerId,
            rule,
            rule.limit - lookups.length,
            excluded,
          );
    return { lookups, projectLookups };
  }
}
