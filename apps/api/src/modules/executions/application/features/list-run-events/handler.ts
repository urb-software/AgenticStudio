import { Inject, Injectable } from '@nestjs/common';
import { isRunId } from '../../../domain/value-objects/run-id.js';
import type { RunEvent } from '../../../domain/value-objects/run-event.js';
import { RUN_LOG, type RunLog } from '../../ports/run-log.js';
import { RUN_REPOSITORY, type RunRepository } from '../../../domain/repositories/run-repository.js';
import { RunNotFoundError } from '../../../domain/errors/run-errors.js';

export const RUN_EVENTS_PAGE = { default: 500, max: 1000 } as const;

export interface ListRunEventsInput {
  runId: string;
  after: number;
  limit: number;
  /** Only this Run step's events; the Run id still scopes the read. */
  step?: number;
}

export interface ListRunEventsResult {
  events: RunEvent[];
  next?: number;
}

/** Throws {@link RunNotFoundError}, also for an id that is not a UUID. */
@Injectable()
export class ListRunEventsHandler {
  constructor(
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    @Inject(RUN_LOG) private readonly log: RunLog,
  ) {}

  async execute(input: ListRunEventsInput): Promise<ListRunEventsResult> {
    const { runId, after, limit, step } = input;
    if (!isRunId(runId) || !(await this.runs.exists(runId))) throw new RunNotFoundError();
    // One more than asked tells whether another page follows.
    const events = await this.log.listAfter(runId, after, limit + 1, step);
    if (events.length <= limit) return { events };
    const page = events.slice(0, limit);
    return { events: page, next: page.at(-1)!.seq };
  }
}
