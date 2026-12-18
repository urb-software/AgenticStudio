import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JobAlreadyActiveError,
  type JobQueue,
  type JobQueues,
  type QueueDefinition,
} from '../../../../queue/job-queue.js';
import { InMemoryAuditStore } from '../../__tests__/in-memory-audit-store.js';
import { AUDIT_CLEANUP_QUEUE, ApiTokenAuditCleanupJob } from '../api-token-audit-cleanup.js';
import type { AuditEntry } from '../api-token-audit.js';

const NOW = new Date('2026-12-18T10:00:00.000Z');
const DAY = 86_400_000;

function setup() {
  const store = new InMemoryAuditStore();
  const enqueue = vi.fn<(id: string, payload: Record<string, never>) => Promise<void>>(
    async () => {},
  );
  let definition: QueueDefinition<Record<string, never>> | undefined;
  const queues = {
    register: (def: QueueDefinition<Record<string, never>>) => {
      definition = def;
      return { enqueue, cancel: async () => false } as JobQueue<Record<string, never>>;
    },
  } as unknown as JobQueues;
  const job = new ApiTokenAuditCleanupJob(queues, store, () => new Date(Date.now()));
  return { store, enqueue, job, definition: () => definition! };
}

const row = (occurredAt: Date): AuditEntry => ({
  occurredAt,
  actor: 'operator',
  tokenId: null,
  action: 'request.denied',
  projectId: null,
  result: 'denied',
  reason: 'unknown_token',
  ip: '203.0.113.7',
  correlationId: 'c',
  route: 'GET /x',
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ApiTokenAuditCleanupJob', () => {
  it('registers its queue, and the processor deletes the rows past retention', async () => {
    const { store, job, definition } = setup();
    await store.append(row(new Date(NOW.getTime() - 91 * DAY)));
    await store.append(row(new Date(NOW.getTime() - DAY)));

    job.onModuleInit();
    await definition().process({
      id: 'x',
      payload: {},
      signal: new AbortController().signal,
    });

    expect(definition().name).toBe(AUDIT_CLEANUP_QUEUE);
    expect(store.rows).toHaveLength(1);
  });

  it('enqueues one minute after start and then every day, and stops at shutdown', async () => {
    const { job, enqueue } = setup();
    job.onModuleInit();
    job.onApplicationBootstrap();

    await vi.advanceTimersByTimeAsync(59_000);
    expect(enqueue).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith('api-token-audit-cleanup', {});
    await vi.advanceTimersByTimeAsync(DAY);
    expect(enqueue).toHaveBeenCalledTimes(2);

    job.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(3 * DAY);
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it('treats a job that is still waiting or running as a no-op, and logs any other failure by class', async () => {
    const { job, enqueue } = setup();
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    job.onModuleInit();

    enqueue.mockRejectedValueOnce(new JobAlreadyActiveError(AUDIT_CLEANUP_QUEUE, 'x'));
    await job.enqueue();
    expect(error).not.toHaveBeenCalled();

    enqueue.mockRejectedValueOnce(new Error('redis://secret@host'));
    await job.enqueue();
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(error.mock.calls)).not.toContain('secret');
  });
});
