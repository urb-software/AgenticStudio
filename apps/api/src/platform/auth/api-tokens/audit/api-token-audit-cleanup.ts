import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { redactSecrets } from '../../../http/redact.js';
import { type JobQueue, JobAlreadyActiveError, JobQueues } from '../../../queue/job-queue.js';
import { API_TOKEN_CLOCK, type Clock } from '../api-token-clock.js';
import {
  API_TOKEN_AUDIT_STORE,
  type ApiTokenAuditStore,
  AUDIT_CLEANUP_BATCH,
  AUDIT_RETENTION_DAYS,
} from './api-token-audit.js';

const DAY_MS = 86_400_000;

/** Deletes audit rows past their retention, a batch at a time. */
export class ApiTokenAuditCleanup {
  constructor(
    private readonly store: ApiTokenAuditStore,
    private readonly clock: Clock,
    private readonly batch = AUDIT_CLEANUP_BATCH,
  ) {}

  /** Returns how many rows were deleted; throws the abort reason if `signal` aborts. */
  async run(signal: AbortSignal): Promise<number> {
    const cutoff = new Date(this.clock().getTime() - AUDIT_RETENTION_DAYS * DAY_MS);
    let total = 0;
    for (;;) {
      signal.throwIfAborted();
      const deleted = await this.store.deleteOlderThan(cutoff, this.batch);
      total += deleted;
      if (deleted < this.batch) return total;
    }
  }
}

export const AUDIT_CLEANUP_QUEUE = 'api-token-audit-cleanup';
const JOB_ID = 'api-token-audit-cleanup';
const JOB_TIMEOUT_MS = 10 * 60 * 1000;
// The first run waits for the app to settle; then one a day.
const FIRST_RUN_DELAY_MS = 60_000;

/**
 * The daily clean-up on the platform queue: an in-process timer enqueues one job a day (the
 * fixed job id keeps two from overlapping) and the queue's worker runs it.
 */
@Injectable()
export class ApiTokenAuditCleanupJob
  implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger('ApiTokenAuditCleanup');
  private readonly cleanup: ApiTokenAuditCleanup;
  private queue?: JobQueue<Record<string, never>>;
  private first?: NodeJS.Timeout;
  private daily?: NodeJS.Timeout;

  constructor(
    private readonly queues: JobQueues,
    @Inject(API_TOKEN_AUDIT_STORE) store: ApiTokenAuditStore,
    @Inject(API_TOKEN_CLOCK) clock: Clock,
  ) {
    this.cleanup = new ApiTokenAuditCleanup(store, clock);
  }

  onModuleInit(): void {
    this.queue = this.queues.register<Record<string, never>>({
      name: AUDIT_CLEANUP_QUEUE,
      timeoutMs: JOB_TIMEOUT_MS,
      process: async ({ signal }) => {
        const deleted = await this.cleanup.run(signal);
        if (deleted > 0)
          this.logger.log(`Deleted ${deleted} API token audit row(s) past retention.`);
      },
      onFailed: async (_job, failure) => {
        this.logger.warn(`The API token audit clean-up did not finish [${failure.reason}].`);
      },
      reconcile: async () => {},
    });
  }

  onApplicationBootstrap(): void {
    this.first = setTimeout(() => void this.enqueue(), FIRST_RUN_DELAY_MS);
    this.daily = setInterval(() => void this.enqueue(), DAY_MS);
    this.first.unref();
    this.daily.unref();
  }

  onApplicationShutdown(): void {
    clearTimeout(this.first);
    clearInterval(this.daily);
  }

  /** Adds the day's job; a job still waiting or running makes this a no-op. */
  async enqueue(): Promise<void> {
    try {
      await this.queue?.enqueue(JOB_ID, {});
    } catch (error) {
      if (error instanceof JobAlreadyActiveError) return;
      this.logger.error(
        'Could not queue the API token audit clean-up; it is tried again tomorrow.',
        redactSecrets(error instanceof Error ? error.message : String(error)),
      );
    }
  }
}
