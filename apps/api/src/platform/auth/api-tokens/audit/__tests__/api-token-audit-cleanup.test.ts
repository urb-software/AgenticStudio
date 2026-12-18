import { describe, expect, it } from 'vitest';
import { InMemoryAuditStore } from '../../__tests__/in-memory-audit-store.js';
import { AUDIT_RETENTION_DAYS, type AuditEntry } from '../api-token-audit.js';
import { ApiTokenAuditCleanup } from '../api-token-audit-cleanup.js';

const NOW = new Date('2026-12-18T10:00:00.000Z');
const DAY = 86_400_000;
const daysAgo = (days: number, extraMs = 0) => new Date(NOW.getTime() - days * DAY + extraMs);

function entry(occurredAt: Date): AuditEntry {
  return {
    occurredAt,
    actor: 'operator',
    tokenId: null,
    action: 'request.denied',
    projectId: null,
    result: 'denied',
    reason: 'unknown_token',
    ip: '203.0.113.7',
    correlationId: 'c',
    route: 'GET /api/projects',
  };
}

describe('ApiTokenAuditCleanup', () => {
  it('deletes only rows older than 90 days, by the fixed clock', async () => {
    const store = new InMemoryAuditStore();
    expect(AUDIT_RETENTION_DAYS).toBe(90);
    for (const at of [daysAgo(91), daysAgo(90, -1), daysAgo(90), daysAgo(89), NOW]) {
      await store.append(entry(at));
    }

    const deleted = await new ApiTokenAuditCleanup(store, () => NOW).run(
      new AbortController().signal,
    );

    expect(deleted).toBe(2);
    expect(store.rows.map((row) => row.occurredAt)).toEqual([daysAgo(90), daysAgo(89), NOW]);
  });

  it('deletes in batches until nothing old is left', async () => {
    const store = new InMemoryAuditStore();
    for (let i = 0; i < 25; i += 1) await store.append(entry(daysAgo(120)));
    await store.append(entry(daysAgo(1)));
    const batches: number[] = [];
    const spy = store.deleteOlderThan.bind(store);
    store.deleteOlderThan = async (cutoff, limit) => {
      const count = await spy(cutoff, limit);
      batches.push(count);
      return count;
    };

    const deleted = await new ApiTokenAuditCleanup(store, () => NOW, 10).run(
      new AbortController().signal,
    );

    expect(deleted).toBe(25);
    expect(batches).toEqual([10, 10, 5]);
    expect(store.rows).toHaveLength(1);
  });

  it('stops between batches when the job is aborted', async () => {
    const store = new InMemoryAuditStore();
    for (let i = 0; i < 30; i += 1) await store.append(entry(daysAgo(120)));
    const controller = new AbortController();
    const spy = store.deleteOlderThan.bind(store);
    store.deleteOlderThan = async (cutoff, limit) => {
      const count = await spy(cutoff, limit);
      controller.abort(new Error('timeout'));
      return count;
    };

    await expect(
      new ApiTokenAuditCleanup(store, () => NOW, 10).run(controller.signal),
    ).rejects.toThrow('timeout');

    expect(store.rows).toHaveLength(20);
  });
});
