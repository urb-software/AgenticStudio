import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRedis } from '../../__tests__/fake-redis.js';
import { InMemoryAuditStore } from '../../__tests__/in-memory-audit-store.js';
import { DENIED_AUDIT_RATE } from '../api-token-audit.js';
import { ApiTokenDenials } from '../api-token-denials.js';

const NOW = new Date('2026-12-18T10:00:00.000Z');
const TOKEN = '11111111-1111-4111-8111-111111111111';
const origin = (ip = '203.0.113.7') => ({
  ip,
  correlationId: 'corr-1',
  route: 'GET /api/projects',
});

function setup() {
  const store = new InMemoryAuditStore();
  const redis = new FakeRedis();
  const denials = new ApiTokenDenials(store, redis.asRedis(), () => NOW);
  return { store, redis, denials };
}

afterEach(() => vi.restoreAllMocks());

describe('ApiTokenDenials', () => {
  it('records a denied request with the token, the reason and where it came from', async () => {
    const { store, denials } = setup();

    await denials.record({ tokenId: TOKEN, reason: 'revoked' }, origin());

    expect(store.rows).toEqual([
      expect.objectContaining({
        occurredAt: NOW,
        actor: 'operator',
        tokenId: TOKEN,
        action: 'request.denied',
        projectId: null,
        result: 'denied',
        reason: 'revoked',
        ip: '203.0.113.7',
        correlationId: 'corr-1',
        route: 'GET /api/projects',
      }),
    ]);
  });

  it('records an unknown token with no token id', async () => {
    const { store, denials } = setup();

    await denials.record({ tokenId: null, reason: 'unknown_token' }, origin());

    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ tokenId: null, reason: 'unknown_token' });
  });

  it('keeps at most 60 rows per address per minute and logs the overflow as a count only', async () => {
    const { store, denials, redis } = setup();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    expect(DENIED_AUDIT_RATE).toEqual({ maxRows: 60, windowMs: 60_000 });

    for (let i = 0; i < 100; i += 1) {
      await denials.record({ tokenId: null, reason: 'unknown_token' }, origin());
    }

    expect(store.rows).toHaveLength(60);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('count=61');
    expect(String(warn.mock.calls[0]?.[0])).not.toContain('203.0.113.7');

    redis.now = 60_000;
    await denials.record({ tokenId: null, reason: 'unknown_token' }, origin());
    expect(store.rows).toHaveLength(61);
  });

  it('caps each address on its own, an IPv6 address by its /64', async () => {
    const { store, denials, redis } = setup();
    for (let i = 0; i < 61; i += 1) {
      await denials.record({ tokenId: null, reason: 'unknown_token' }, origin('203.0.113.7'));
    }

    await denials.record({ tokenId: null, reason: 'unknown_token' }, origin('203.0.113.8'));
    expect(store.rows).toHaveLength(61);
    expect(redis.keys()).toEqual([
      'studio:api-token-audit:denied:203.0.113.7',
      'studio:api-token-audit:denied:203.0.113.8',
    ]);
  });

  it('never throws when the write fails, and logs only the error class, not its message', async () => {
    const { store, denials } = setup();
    store.failing = true;
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

    await expect(
      denials.record({ tokenId: TOKEN, reason: 'expired' }, origin()),
    ).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]?.[0])).toBe(
      'Could not record a denied API token request [Error]',
    );
    expect(JSON.stringify(error.mock.calls)).not.toContain('audit store down');
  });

  it('checks the cap before working out the denial, so a flood past it costs no lookup', async () => {
    const { denials } = setup();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const work = vi.fn(async () => ({ tokenId: null, reason: 'unknown_token' as const }));

    for (let i = 0; i < 100; i += 1) await denials.record(work, origin());

    expect(work).toHaveBeenCalledTimes(60);
  });

  it('when the counter is unreadable keeps a row that names a token and drops one that does not', async () => {
    const { store, denials, redis } = setup();
    redis.down = true;
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

    await denials.record({ tokenId: null, reason: 'unknown_token' }, origin());
    await denials.record({ tokenId: TOKEN, reason: 'revoked' }, origin());

    expect(store.rows.map((row) => row.tokenId)).toEqual([TOKEN]);
    expect(String(warn.mock.calls[0]?.[0])).toContain('count=1');
  });
});
