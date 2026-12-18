import { describe, expect, it } from 'vitest';
import { FieldProblemException, ProblemException } from '../../../http/problem-details.js';
import { ApiTokensService } from '../api-tokens.service.js';
import { InMemoryApiTokenStore, FixedProjects } from './in-memory-api-token-store.js';
import { hashApiTokenValue } from '../api-token-value.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

function setup(names: Record<string, string> = { [A]: 'Alpha', [B]: 'Beta' }) {
  const store = new InMemoryApiTokenStore();
  const service = new ApiTokensService(store, new FixedProjects(names), () => NOW);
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

    const afterDelete = new ApiTokensService(store, new FixedProjects({}), () => NOW);

    expect((await afterDelete.list())[0]!.reach).toEqual({ kind: 'listed', projects: [] });
  });
});
