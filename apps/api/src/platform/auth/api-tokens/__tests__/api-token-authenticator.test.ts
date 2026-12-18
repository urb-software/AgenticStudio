import { describe, expect, it } from 'vitest';
import { testConfig } from '../../../../__tests__/test-config.js';
import { ApiTokenAuthenticator, ApiTokenRateLimitedError } from '../api-token-authenticator.js';
import { ApiTokenRateLimiter } from '../api-token-rate-limiter.js';
import { statusOf } from '../api-token-status.js';
import { generateApiTokenValue, hashApiTokenValue, prefixOf } from '../api-token-value.js';
import type { NewApiToken } from '../api-token-store.js';
import { FakeRedis } from './fake-redis.js';
import { InMemoryApiTokenStore } from './in-memory-api-token-store.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

function setup(enabled = true) {
  const store = new InMemoryApiTokenStore();
  const redis = new FakeRedis();
  let now = NOW;
  const authenticator = new ApiTokenAuthenticator(
    store,
    testConfig({ apiTokensEnabled: enabled }),
    () => now,
    new ApiTokenRateLimiter(redis.asRedis()),
  );
  async function issue(overrides: Partial<NewApiToken> = {}) {
    const value = generateApiTokenValue();
    const created = await store.createIfAllowed(
      {
        name: `t${store.rows.length}`,
        prefix: prefixOf(value),
        tokenHash: hashApiTokenValue(value),
        scope: 'read',
        allProjects: false,
        projectIds: [A],
        expiresAt: at(86_400_000),
        ...overrides,
      },
      NOW,
      20,
    );
    if (created.status !== 'created') throw new Error('not created');
    return { value, row: created.token };
  }
  return { store, redis, authenticator, issue, setNow: (value: Date) => (now = value) };
}

const header = (value: string) => `Bearer ${value}`;

describe('ApiTokenAuthenticator', () => {
  it('accepts a valid token and answers its reach', async () => {
    const { authenticator, issue } = setup();
    const { value } = await issue({ projectIds: [A] });

    const reach = await authenticator.authenticate(header(value), 'read');

    expect(reach?.allows(A)).toBe(true);
    expect(reach?.allows(B)).toBe(false);
  });

  it('answers "all" for an all-Projects token, including a Project that comes later', async () => {
    const { authenticator, issue } = setup();
    const { value } = await issue({ allProjects: true, projectIds: [] });

    const reach = await authenticator.authenticate(header(value), 'read');

    expect(reach?.allows(B)).toBe(true);
  });

  it('refuses unknown, malformed, revoked, expired and switched-off tokens alike', async () => {
    const { authenticator, issue, store, setNow } = setup();
    const valid = await issue();
    const revoked = await issue();
    revoked.row.revokedAt = NOW;
    const expired = await issue({ expiresAt: at(1000) });
    setNow(at(2000));

    const refused = [
      header(generateApiTokenValue()),
      header('sat_short'),
      header(`${valid.value}x`),
      header(revoked.value),
      header(expired.value),
      `Bearer ${valid.value} extra`,
      valid.value,
      undefined,
    ];
    for (const authorization of refused) {
      expect(
        await authenticator.authenticate(authorization, 'read'),
        `${authorization}`,
      ).toBeNull();
    }
    expect(store.rows.find((row) => row.tokenHash === hashApiTokenValue(valid.value))).toBeTruthy();
    expect(await authenticator.authenticate(header(valid.value), 'read')).not.toBeNull();

    const off = setup(false);
    const { value } = await off.issue();
    expect(await off.authenticator.authenticate(header(value), 'read')).toBeNull();
  });

  it('refuses a token that is revoked and also past its expiry, and shows it as revoked', async () => {
    const { authenticator, issue, setNow } = setup();
    const { value, row } = await issue({ expiresAt: at(1000) });
    row.revokedAt = NOW;
    setNow(at(2000));

    expect(await authenticator.authenticate(header(value), 'read')).toBeNull();
    expect(statusOf(row, at(2000))).toBe('revoked');
  });

  it('refuses a token that lacks the scope the route needs', async () => {
    const { authenticator, issue } = setup();
    const { value } = await issue();
    expect(await authenticator.authenticate(header(value), 'write' as 'read')).toBeNull();
  });

  it('reads the store on every request, so a revocation applies at once', async () => {
    const { authenticator, issue } = setup();
    const { value, row } = await issue();
    expect(await authenticator.authenticate(header(value), 'read')).not.toBeNull();

    row.revokedAt = NOW;

    expect(await authenticator.authenticate(header(value), 'read')).toBeNull();
  });

  it('sets last used on the first success and at most once a minute after', async () => {
    const { authenticator, issue, setNow } = setup();
    const { value, row } = await issue();
    expect(row.lastUsedAt).toBeNull();

    await authenticator.authenticate(header(value), 'read');
    expect(row.lastUsedAt).toEqual(NOW);

    setNow(at(59_000));
    await authenticator.authenticate(header(value), 'read');
    expect(row.lastUsedAt).toEqual(NOW);

    setNow(at(61_000));
    await authenticator.authenticate(header(value), 'read');
    expect(row.lastUsedAt).toEqual(at(61_000));
  });

  it('never sets last used on a failed request', async () => {
    const { authenticator, issue, setNow } = setup();
    const { value, row } = await issue({ expiresAt: at(1000) });
    const wrongScope = await issue();

    setNow(at(2000));
    await authenticator.authenticate(header(value), 'read');
    await authenticator.authenticate(header(wrongScope.value), 'write' as 'read');

    expect(row.lastUsedAt).toBeNull();
    expect(wrongScope.row.lastUsedAt).toBeNull();
  });
  describe('rate limit', () => {
    it('refuses the 121st request with the token prefix and the wait, before last used moves', async () => {
      const { authenticator, issue } = setup();
      const { value, row } = await issue();
      for (let i = 0; i < 120; i += 1) await authenticator.authenticate(header(value), 'read');
      row.lastUsedAt = null;

      const refused = await authenticator.authenticate(header(value), 'read').catch((e) => e);

      expect(refused).toBeInstanceOf(ApiTokenRateLimitedError);
      expect(refused).toMatchObject({ prefix: row.prefix, retryAfterSeconds: 60 });
      expect(JSON.stringify(refused)).not.toContain(value);
      expect(row.lastUsedAt).toBeNull();
    });

    it('does not count unknown, revoked, expired or wrong-scope tokens', async () => {
      const { authenticator, issue, redis } = setup();
      const revoked = await issue();
      revoked.row.revokedAt = NOW;

      await authenticator.authenticate(header(generateApiTokenValue()), 'read');
      await authenticator.authenticate(header(revoked.value), 'read');
      await authenticator.authenticate(header((await issue()).value), 'write' as never);

      expect(redis.evals).toHaveLength(0);
    });

    it('counts a token on its own', async () => {
      const { authenticator, issue } = setup();
      const first = await issue();
      const second = await issue();
      for (let i = 0; i < 121; i += 1) {
        await authenticator.authenticate(header(first.value), 'read').catch(() => null);
      }

      expect(await authenticator.authenticate(header(second.value), 'read')).not.toBeNull();
    });
  });
});
