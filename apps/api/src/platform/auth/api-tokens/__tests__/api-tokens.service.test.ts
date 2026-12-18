import { describe, expect, it } from 'vitest';
import { FieldProblemException, ProblemException } from '../../../http/problem-details.js';
import { MAX_ACTIVE_TOKENS } from '../api-token-limits.js';
import type { AuditOrigin } from '../audit/api-token-audit.js';
import { ApiTokensService } from '../api-tokens.service.js';
import { InMemoryApiTokenStore, FixedProjects } from './in-memory-api-token-store.js';
import { hashApiTokenValue } from '../api-token-value.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

const ORIGIN: AuditOrigin = {
  ip: '203.0.113.9',
  correlationId: '33333333-3333-4333-8333-333333333333',
  route: 'POST /api/api-tokens/:id/revoke',
};

/** The service as the controller drives it, every call from the same request origin. */
function serviceOver(store: InMemoryApiTokenStore, projects: FixedProjects, clock: () => Date) {
  const service = new ApiTokensService(store, store.audit, projects, clock);
  return {
    create: (input: Parameters<ApiTokensService['create']>[0]) => service.create(input, ORIGIN),
    list: () => service.list(),
    revoke: (id: string) => service.revoke(id, ORIGIN),
    revokeAll: () => service.revokeAll(ORIGIN),
    history: (id: string, query?: Parameters<ApiTokensService['history']>[1]) =>
      service.history(id, query ?? {}),
  };
}

function setup(names: Record<string, string> = { [A]: 'Alpha', [B]: 'Beta' }) {
  const store = new InMemoryApiTokenStore();
  const service = serviceOver(store, new FixedProjects(names), () => NOW);
  return { store, service };
}

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (cause: unknown) => cause,
  );
  expect(error).toBeInstanceOf(ProblemException);
  return error as ProblemException;
}

describe('creating an API token', () => {
  it('returns the value once and stores only its hash and first 8 characters', async () => {
    const { store, service } = setup();

    const created = await service.create({ name: 'CI', projects: [A], expiresAt: inDays(30) });

    expect(created.value).toMatch(/^sat_[A-Za-z0-9_-]{43}$/);
    expect(created.token.prefix).toBe(created.value.slice(0, 8));
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]!.tokenHash).toBe(hashApiTokenValue(created.value));
    expect(JSON.stringify(store.rows)).not.toContain(created.value);
  });

  it('shows listed Projects by name and all Projects as such', async () => {
    const { service } = setup();

    const listed = await service.create({ name: 'one', projects: [B, A], expiresAt: inDays(7) });
    const all = await service.create({ name: 'two', projects: 'all', expiresAt: inDays(7) });

    expect(listed.token.reach).toEqual({
      kind: 'listed',
      projects: [
        { id: B, name: 'Beta' },
        { id: A, name: 'Alpha' },
      ],
    });
    expect(all.token.reach).toEqual({ kind: 'all' });
  });

  it('trims the name and stores a repeated Project once', async () => {
    const { store, service } = setup();

    const created = await service.create({
      name: '  CI  ',
      projects: [A, A],
      expiresAt: inDays(7),
    });

    expect(created.token.name).toBe('CI');
    expect(store.rows[0]!.projectIds).toEqual([A]);
  });

  it.each([
    ['empty', ''],
    ['blank', '   '],
  ])('refuses a %s name on the name field', async (_label, name) => {
    const { store, service } = setup();

    const error = await refusal(service.create({ name, projects: 'all', expiresAt: inDays(7) }));

    expect(error).toBeInstanceOf(FieldProblemException);
    expect(error.getStatus()).toBe(400);
    expect(error.problem.errors?.[0]?.path).toBe('name');
    expect(store.rows).toEqual([]);
  });

  it.each([
    ['in the past', inDays(-1)],
    ['more than a year away', inDays(366)],
  ])('refuses an expiry %s on the expiresAt field', async (_label, expiresAt) => {
    const { store, service } = setup();

    const error = await refusal(service.create({ name: 'CI', projects: 'all', expiresAt }));

    expect(error.getStatus()).toBe(400);
    expect(error.problem.errors?.[0]?.path).toBe('expiresAt');
    expect(store.rows).toEqual([]);
  });

  it('refuses an empty list of Projects on the projects field', async () => {
    const { service } = setup();

    const error = await refusal(service.create({ name: 'CI', projects: [], expiresAt: inDays(7) }));

    expect(error.getStatus()).toBe(400);
    expect(error.problem.errors?.[0]?.path).toBe('projects');
  });

  it('refuses a Project that does not exist and names it', async () => {
    const { store, service } = setup();
    const unknown = '33333333-3333-4333-8333-333333333333';

    const error = await refusal(
      service.create({ name: 'CI', projects: [A, unknown], expiresAt: inDays(7) }),
    );

    expect(error.getStatus()).toBe(400);
    expect(error.problem.errors?.[0]?.path).toBe('projects');
    expect(store.rows).toEqual([]);
  });

  it('refuses a name an active token uses, case aside, with a 409 on the name', async () => {
    const { service } = setup();
    await service.create({ name: 'CI', projects: 'all', expiresAt: inDays(7) });

    const error = await refusal(
      service.create({ name: 'ci', projects: 'all', expiresAt: inDays(7) }),
    );

    expect(error.getStatus()).toBe(409);
    expect(error.problem.errors?.[0]?.path).toBe('name');
  });

  it('refuses a 21st active token with a 409', async () => {
    const { service } = setup();
    for (let n = 0; n < 20; n += 1) {
      await service.create({ name: `t${n}`, projects: 'all', expiresAt: inDays(7) });
    }

    const error = await refusal(
      service.create({ name: 'one more', projects: 'all', expiresAt: inDays(7) }),
    );

    expect(error.getStatus()).toBe(409);
    expect(error.problem.errors).toBeUndefined();
    expect(error.problem.detail).toContain('20');
  });
});

describe('listing API tokens', () => {
  it('lists newest first with a status, and never a value or hash', async () => {
    const { store, service } = setup();
    const first = await service.create({ name: 'old', projects: [A], expiresAt: inDays(7) });
    await service.create({ name: 'new', projects: 'all', expiresAt: inDays(30) });
    store.rows.find((row) => row.name === 'old')!.expiresAt = inDays(-1);

    const list = await service.list();

    expect(list.map((token) => [token.name, token.status])).toEqual([
      ['new', 'active'],
      ['old', 'expired'],
    ]);
    expect(list[0]).toMatchObject({ lastUsedAt: null, scope: 'read', reach: { kind: 'all' } });
    expect(JSON.stringify(list)).not.toContain(first.value);
    expect(JSON.stringify(list)).not.toContain(hashApiTokenValue(first.value));
  });

  it('leaves a deleted Project out of a listed token', async () => {
    const { store, service } = setup({ [A]: 'Alpha' });
    await service.create({ name: 'CI', projects: [A], expiresAt: inDays(7) });

    const afterDelete = serviceOver(store, new FixedProjects({}), () => NOW);

    expect((await afterDelete.list())[0]!.reach).toEqual({ kind: 'listed', projects: [] });
  });
});

describe('revoking API tokens', () => {
  const LATER = new Date(NOW.getTime() + 3_600_000);

  async function twoTokens() {
    const { store, service } = setup();
    const one = await service.create({ name: 'one', projects: 'all', expiresAt: inDays(30) });
    const two = await service.create({ name: 'two', projects: 'all', expiresAt: inDays(30) });
    return { store, service, one: one.token, two: two.token };
  }

  it('revokes one token and lists it as revoked with its time', async () => {
    const { store, one, two } = await twoTokens();
    const later = serviceOver(store, new FixedProjects({}), () => LATER);

    const revoked = await later.revoke(one.id);

    expect(revoked).toMatchObject({ id: one.id, status: 'revoked', revokedAt: LATER });
    const list = await later.list();
    expect(list.find((token) => token.id === one.id)).toMatchObject({ status: 'revoked' });
    expect(list.find((token) => token.id === two.id)).toMatchObject({
      status: 'active',
      revokedAt: null,
    });
  });

  it('answers a repeated revoke with the same view and keeps the first time', async () => {
    const { store, one } = await twoTokens();
    const first = serviceOver(store, new FixedProjects({}), () => LATER);
    await first.revoke(one.id);
    const again = serviceOver(store, new FixedProjects({}), () => inDays(1));

    const repeated = await again.revoke(one.id);

    expect(repeated.status).toBe('revoked');
    expect(repeated.revokedAt).toEqual(LATER);
  });

  it('leaves an expired token expired, with no revocation time', async () => {
    const { store, service, one } = await twoTokens();
    store.rows.find((row) => row.id === one.id)!.expiresAt = inDays(-1);

    const view = await service.revoke(one.id);

    expect(view).toMatchObject({ status: 'expired', revokedAt: null });
  });

  it('answers 404 for an unknown token', async () => {
    const { service } = setup();

    const error = await refusal(service.revoke('00000000-0000-4000-8000-0000000000ff'));

    expect(error.getStatus()).toBe(404);
  });

  it('revokes every active token at one time and counts them, expired and revoked ones apart', async () => {
    const { store, service, one, two } = await twoTokens();
    await service.create({ name: 'three', projects: 'all', expiresAt: inDays(30) });
    store.rows.find((row) => row.id === one.id)!.expiresAt = inDays(-1);
    await service.revoke(two.id);
    const later = serviceOver(store, new FixedProjects({}), () => LATER);

    const result = await later.revokeAll();

    expect(result).toEqual({ revoked: 1 });
    const times = store.rows.map((row) => row.revokedAt?.getTime() ?? null);
    expect(times.filter((time) => time === LATER.getTime())).toHaveLength(1);
    expect(store.rows.find((row) => row.id === one.id)!.revokedAt).toBeNull();
    expect(await later.revokeAll()).toEqual({ revoked: 0 });
  });

  it('gives a revoked token its name back', async () => {
    const { service, one } = await twoTokens();
    await service.revoke(one.id);

    const again = await service.create({ name: 'ONE', projects: 'all', expiresAt: inDays(30) });

    expect(again.token.name).toBe('ONE');
  });

  it('frees a place in the limit when a token is revoked', async () => {
    const { service } = setup();
    const created = [];
    for (let index = 0; index < MAX_ACTIVE_TOKENS; index += 1) {
      created.push(
        await service.create({ name: `t${index}`, projects: 'all', expiresAt: inDays(30) }),
      );
    }
    await expect(
      service.create({ name: 'over', projects: 'all', expiresAt: inDays(30) }),
    ).rejects.toMatchObject({ status: 409 });

    await service.revoke(created[0]!.token.id);

    const next = await service.create({ name: 'over', projects: 'all', expiresAt: inDays(30) });
    expect(next.token.name).toBe('over');
  });
});

describe('the name limit', () => {
  it('counts the name without its surrounding spaces', async () => {
    const { service } = setup();

    const created = await service.create({
      name: `  ${'a'.repeat(100)}  `,
      projects: 'all',
      expiresAt: inDays(7),
    });

    expect(created.token.name).toHaveLength(100);
  });
});

describe('the audit of token lifecycle events', () => {
  it('records a created token with the operator, the origin and no Project', async () => {
    const { store, service } = setup();

    const { token } = await service.create({ name: 'CI', projects: [A], expiresAt: inDays(7) });

    expect(store.audit.rows).toEqual([
      expect.objectContaining({
        occurredAt: NOW,
        actor: 'operator',
        tokenId: token.id,
        action: 'token.created',
        projectId: null,
        result: 'ok',
        reason: null,
        ip: ORIGIN.ip,
        correlationId: ORIGIN.correlationId,
        route: ORIGIN.route,
      }),
    ]);
  });

  it('records nothing for a create that is refused', async () => {
    const { store, service } = setup();

    await service.create({ name: '', projects: [A], expiresAt: inDays(7) }).catch(() => null);

    expect(store.audit.rows).toEqual([]);
  });

  it('records a revoke once, and nothing for a repeat, an expired or an unknown token', async () => {
    const { store, service } = setup();
    const { token } = await service.create({ name: 'CI', projects: 'all', expiresAt: inDays(7) });

    await service.revoke(token.id);
    await service.revoke(token.id);
    await service.revoke('00000000-0000-4000-8000-0000000000ff').catch(() => null);

    expect(store.audit.rows.map((row) => [row.action, row.tokenId])).toEqual([
      ['token.created', token.id],
      ['token.revoked', token.id],
    ]);
  });

  it('records revoke-all as one row per revoked token, sharing one correlation id', async () => {
    const { store, service } = setup();
    const one = await service.create({ name: 'one', projects: 'all', expiresAt: inDays(7) });
    const two = await service.create({ name: 'two', projects: 'all', expiresAt: inDays(7) });
    const gone = await service.create({ name: 'gone', projects: 'all', expiresAt: inDays(7) });
    await service.revoke(gone.token.id);

    await service.revokeAll();

    const rows = store.audit.rows.filter((row) => row.action === 'token.revoke_all');
    expect(rows.map((row) => row.tokenId).sort()).toEqual([one.token.id, two.token.id].sort());
    expect(new Set(rows.map((row) => row.correlationId))).toEqual(new Set([ORIGIN.correlationId]));
    expect(rows.every((row) => row.result === 'ok' && row.actor === 'operator')).toBe(true);
  });

  it('records nothing for a revoke-all that finds no active token', async () => {
    const { store, service } = setup();

    await service.revokeAll();

    expect(store.audit.rows).toEqual([]);
  });

  it('never stores the value, its hash or its prefix in an audit row', async () => {
    const { store, service } = setup();
    const { value, token } = await service.create({
      name: 'CI',
      projects: 'all',
      expiresAt: inDays(7),
    });
    await service.revoke(token.id);

    const text = JSON.stringify(store.audit.rows);
    expect(text).not.toContain(value);
    expect(text).not.toContain(hashApiTokenValue(value));
    expect(text).not.toContain(value.slice(0, 8));
  });
});

describe('the history of a token', () => {
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

  it("lists the token's rows newest first with the Project name when there is one", async () => {
    const { store, service } = setup();
    const { token } = await service.create({ name: 'CI', projects: [A], expiresAt: inDays(7) });
    const base = {
      actor: 'operator',
      tokenId: token.id,
      action: 'request.denied',
      result: 'denied' as const,
      reason: 'not_found_or_outside_reach' as const,
      ip: '203.0.113.7',
      correlationId: 'c',
      route: 'GET /api/projects/:id',
    };
    await store.audit.append({ ...base, occurredAt: at(5), projectId: B });
    await store.audit.append({ ...base, occurredAt: at(9), projectId: null, reason: 'revoked' });

    const history = await service.history(token.id);

    expect(history.items.map((item) => [item.action, item.reason])).toEqual([
      ['request.denied', 'revoked'],
      ['request.denied', 'not_found_or_outside_reach'],
      ['token.created', null],
    ]);
    expect(history.items[1]!.project).toEqual({ id: B, name: 'Beta' });
    expect(history.items[0]!.project).toBeNull();
    expect(history.nextCursor).toBeNull();
  });

  it("never shows another token's rows in a token's history", async () => {
    const { store, service } = setup();
    const a = await service.create({ name: 'A', projects: 'all', expiresAt: inDays(7) });
    const b = await service.create({ name: 'B', projects: 'all', expiresAt: inDays(7) });
    await service.revoke(b.token.id);
    await store.audit.append({
      occurredAt: at(3),
      actor: 'operator',
      tokenId: b.token.id,
      action: 'request.denied',
      projectId: null,
      result: 'denied',
      reason: 'expired',
      ip: '203.0.113.7',
      correlationId: 'only-b',
      route: 'GET /api/projects',
    });

    const forA = await service.history(a.token.id);
    const forB = await service.history(b.token.id);

    expect(forA.items.map((item) => item.tokenId)).toEqual([a.token.id]);
    expect(forB.items.map((item) => item.tokenId)).toEqual([b.token.id, b.token.id, b.token.id]);
    expect(forA.items.map((item) => item.correlationId)).not.toContain('only-b');
  });

  it('pages with a cursor and never repeats or skips a row', async () => {
    const { store, service } = setup();
    const { token } = await service.create({ name: 'CI', projects: 'all', expiresAt: inDays(7) });
    for (let i = 1; i <= 6; i += 1) {
      await store.audit.append({
        occurredAt: at(i),
        actor: 'operator',
        tokenId: token.id,
        action: 'request.denied',
        projectId: null,
        result: 'denied',
        reason: 'revoked',
        ip: '203.0.113.7',
        correlationId: `c${i}`,
        route: 'GET /api/projects',
      });
    }

    const first = await service.history(token.id, { limit: 3 });
    const second = await service.history(token.id, { limit: 3, before: first.nextCursor! });
    const third = await service.history(token.id, { limit: 3, before: second.nextCursor! });

    expect(first.items.map((item) => item.correlationId)).toEqual(['c6', 'c5', 'c4']);
    expect(second.items.map((item) => item.correlationId)).toEqual(['c3', 'c2', 'c1']);
    expect(third.items.map((item) => item.action)).toEqual(['token.created']);
    expect(third.nextCursor).toBeNull();
  });

  it('answers 404 for an unknown token and 400 for a cursor it did not write', async () => {
    const { service } = setup();
    const { token } = await service.create({ name: 'CI', projects: 'all', expiresAt: inDays(7) });

    expect(
      (await refusal(service.history('00000000-0000-4000-8000-0000000000ff'))).getStatus(),
    ).toBe(404);
    expect((await refusal(service.history('not-a-uuid'))).getStatus()).toBe(404);
    expect((await refusal(service.history(token.id, { before: 'junk' }))).getStatus()).toBe(400);
  });
});
