import { createHash, createSecretKey, randomBytes } from 'node:crypto';
import { type INestApplication, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiTokenDenials } from '../platform/auth/api-tokens/audit/api-token-denials.js';
import { ApiTokenAuditCleanup } from '../platform/auth/api-tokens/audit/api-token-audit-cleanup.js';
import {
  API_TOKEN_AUDIT_STORE,
  type ApiTokenAuditStore,
} from '../platform/auth/api-tokens/audit/api-token-audit.js';
import { DATABASE_CLIENT, type DatabaseClient } from '../platform/database/database.module.js';
import {
  signIn,
  startStudioApp,
  startStudioServices,
  STUDIO_ORIGIN,
  type StudioServices,
} from './studio-test-app.js';

// The audit of API tokens over HTTP on the real app (PostgreSQL and Redis via Testcontainers).
// Throwaway tokens generated per run; none is committed.

const WORKER_TOKEN = randomBytes(32).toString('base64');
const CONTROLLER_TOKEN = randomBytes(32).toString('base64');
const digest = (token: string) => createSecretKey(createHash('sha256').update(token).digest());
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

interface AuditRow {
  id: string;
  occurred_at: Date;
  actor: string;
  token_id: string | null;
  action: string;
  project_id: string | null;
  result: string;
  reason: string | null;
  ip: string;
  correlation_id: string;
  route: string;
}

/** Supertest connects over loopback; the address comes back as IPv4, IPv4-mapped or IPv6. */
const LOOPBACK = /^(::ffff:)?127\.0\.0\.1$|^::1$/;

/** Every field of a denied-request row, checked against the answer the caller got. */
function expectDenied(
  row: AuditRow,
  answer: { body: { correlationId?: string } },
  expected: { tokenId: string | null; reason: string; route: string; projectId?: string },
) {
  expect(row).toMatchObject({
    actor: 'operator',
    action: 'request.denied',
    result: 'denied',
    project_id: expected.projectId ?? null,
    token_id: expected.tokenId,
    reason: expected.reason,
    route: expected.route,
    correlation_id: answer.body.correlationId,
  });
  expect(row.ip).toMatch(LOOPBACK);
  expect(row.occurred_at.getTime()).toBeGreaterThan(Date.now() - 60_000);
}

/** Every header of an answer except the ones that differ for each request. */
function sameAnswerHeaders(headers: Record<string, unknown>) {
  const perRequest = new Set(['date', 'etag', 'x-request-id', 'x-correlation-id', 'set-cookie']);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !perRequest.has(name)));
}

describe('API token audit (PostgreSQL + Redis via Testcontainers)', () => {
  let services: StudioServices;
  let app: INestApplication;
  let switchedOff: INestApplication;
  let cookie: string;

  const db = () => app.get<DatabaseClient>(DATABASE_CLIENT);
  const http = () => request(app.getHttpServer());
  const asOperator = (call: request.Test) => call.set({ Origin: STUDIO_ORIGIN, Cookie: cookie });
  const bearer = (value: string) => ({ Authorization: `Bearer ${value}` });
  const rows = () =>
    db().$queryRaw<AuditRow[]>`SELECT * FROM api_token_audit ORDER BY occurred_at, id`;
  /** The audit write runs after the answer is sent, so wait for the rows to show up. */
  const rowsAfterWrite = async (count: number) => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const found = await rows();
      if (found.length >= count) return found;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return rows();
  };
  const noRowsAfterWrite = async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    return rows();
  };
  const makeProject = async (name: string) => {
    const response = await asOperator(http().post('/api/projects')).send({ name });
    expect(response.status).toBe(201);
    return response.body.id as string;
  };
  const makeToken = async (
    projects: 'all' | string[],
    name = `t-${randomBytes(4).toString('hex')}`,
  ) => {
    const response = await asOperator(http().post('/api/api-tokens')).send({
      name,
      projects,
      expiresAt: inDays(30),
    });
    expect(response.status).toBe(201);
    return { value: response.body.value as string, id: response.body.id as string };
  };
  const unknownValue = () => `sat_${randomBytes(32).toString('base64url')}`;
  const clearDeniedCounters = async () => {
    const redis = new Redis(services.config.redisUrl);
    try {
      const keys = await redis.keys('studio:api-token-audit:denied:*');
      if (keys.length > 0) await redis.del(...keys);
    } finally {
      redis.disconnect();
    }
  };

  beforeAll(async () => {
    services = await startStudioServices();
    const config = {
      ...services.config,
      workerToken: digest(WORKER_TOKEN),
      controllerToken: digest(CONTROLLER_TOKEN),
    };
    app = await startStudioApp({ ...config, apiTokensEnabled: true });
    switchedOff = await startStudioApp({ ...config, apiTokensEnabled: false });
    cookie = await signIn(app);
  });

  afterAll(async () => {
    await switchedOff?.close();
    await app?.close();
    await services?.stop();
  });

  beforeEach(async () => {
    await db().$executeRaw`TRUNCATE TABLE api_tokens, api_token_audit`;
    await db().$executeRaw`TRUNCATE TABLE projects CASCADE`;
    await clearDeniedCounters();
  });

  describe('lifecycle events', () => {
    it('records create, revoke and revoke-all with the operator, the origin and one correlation id each', async () => {
      const one = await makeToken('all', 'one');
      const two = await makeToken('all', 'two');
      const three = await makeToken('all', 'three');
      const revoked = await asOperator(http().post(`/api/api-tokens/${one.id}/revoke`));
      const all = await asOperator(http().post('/api/api-tokens/revoke-all'));

      expect(revoked.status).toBe(200);
      expect(all.body).toEqual({ revoked: 2 });
      const found = await rows();
      expect(found.map((row) => row.action)).toEqual([
        'token.created',
        'token.created',
        'token.created',
        'token.revoked',
        'token.revoke_all',
        'token.revoke_all',
      ]);
      for (const row of found) {
        expect(row).toMatchObject({
          actor: 'operator',
          result: 'ok',
          reason: null,
          project_id: null,
        });
        expect(row.ip).not.toBe('');
        expect(row.correlation_id).toMatch(/^[0-9a-f-]{36}$/);
      }
      expect(found[0]!.route).toBe('POST /api/api-tokens');
      expect(found[3]).toMatchObject({
        token_id: one.id,
        route: 'POST /api/api-tokens/:id/revoke',
      });
      const revokeAll = found.filter((row) => row.action === 'token.revoke_all');
      expect(revokeAll.map((row) => row.token_id).sort()).toEqual([two.id, three.id].sort());
      expect(new Set(revokeAll.map((row) => row.correlation_id)).size).toBe(1);
      expect(new Set(found.map((row) => row.correlation_id)).size).toBe(5);
    });

    it('records nothing for a refused create, a repeated revoke or a revoke-all with nothing to revoke', async () => {
      const { id } = await makeToken('all', 'one');
      await asOperator(http().post(`/api/api-tokens/${id}/revoke`));
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      await asOperator(http().post('/api/api-tokens')).send({ name: '', projects: 'all' });
      await asOperator(http().post(`/api/api-tokens/${id}/revoke`));
      await asOperator(http().post('/api/api-tokens/revoke-all'));

      expect(await rows()).toEqual([]);
    });
  });

  describe('when the audit insert fails', () => {
    it('rolls the change back: no token is created, revoked or revoked-all', async () => {
      const keep = await makeToken('all', 'keep');
      await makeToken('all', 'other');
      await db().$executeRaw`ALTER TABLE api_token_audit RENAME TO api_token_audit_off`;
      try {
        const created = await asOperator(http().post('/api/api-tokens')).send({
          name: 'new',
          projects: 'all',
          expiresAt: inDays(7),
        });
        const revoked = await asOperator(http().post(`/api/api-tokens/${keep.id}/revoke`));
        const revokedAll = await asOperator(http().post('/api/api-tokens/revoke-all'));

        expect([created.status, revoked.status, revokedAll.status]).toEqual([500, 500, 500]);
      } finally {
        await db().$executeRaw`ALTER TABLE api_token_audit_off RENAME TO api_token_audit`;
      }

      const stored = await db().$queryRaw<{ name: string; revoked_at: Date | null }[]>`
        SELECT name, revoked_at FROM api_tokens ORDER BY name`;
      expect(stored).toEqual([
        { name: 'keep', revoked_at: null },
        { name: 'other', revoked_at: null },
      ]);
    });
  });

  describe('denied requests', () => {
    it('records a revoked token, an expired one and a token on a route not open to tokens', async () => {
      const revoked = await makeToken('all', 'revoked');
      const expired = await makeToken('all', 'expired');
      const closed = await makeToken('all', 'closed');
      await asOperator(http().post(`/api/api-tokens/${revoked.id}/revoke`));
      await db().$executeRaw`
        UPDATE api_tokens SET expires_at = now() - interval '1 second' WHERE id = ${expired.id}::uuid`;
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      const answers = [
        await http().get('/api/projects').set(bearer(revoked.value)),
        await http().get('/api/projects').set(bearer(expired.value)),
        await http().get('/api/api-tokens').set(bearer(closed.value)),
      ];

      expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401]);
      const found = await rows();
      expect(found.map((row) => [row.token_id, row.reason])).toEqual([
        [revoked.id, 'revoked'],
        [expired.id, 'expired'],
        [closed.id, 'route_not_open'],
      ]);
      expect(found.map((row) => row.route)).toEqual([
        'GET /api/projects',
        'GET /api/projects',
        'GET /api/api-tokens',
      ]);
      const expected = [
        { tokenId: revoked.id, reason: 'revoked', route: 'GET /api/projects' },
        { tokenId: expired.id, reason: 'expired', route: 'GET /api/projects' },
        { tokenId: closed.id, reason: 'route_not_open', route: 'GET /api/api-tokens' },
      ];
      for (const [index, row] of found.entries()) {
        expectDenied(row, answers[index]!, expected[index]!);
      }
    });

    it('records tokens switched off, with no token id', async () => {
      const { value } = await makeToken('all');
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      const answer = await request(switchedOff.getHttpServer())
        .get('/api/projects')
        .set(bearer(value));

      expect(answer.status).toBe(401);
      const found = await rows();
      expect(found).toHaveLength(1);
      expectDenied(found[0]!, answer, {
        tokenId: null,
        reason: 'tokens_disabled',
        route: 'GET /api/projects',
      });
    });

    it("records a Project outside the token's reach as outside_reach with its id, and a listed Project that no longer exists not at all, with identical answers", async () => {
      const alpha = await makeProject('Alpha');
      const beta = await makeProject('Beta');
      const missing = await makeProject('Gone');
      const { value, id } = await makeToken([alpha, missing]);
      await db().$executeRaw`DELETE FROM projects WHERE id = ${missing}::uuid`;
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      const inside = await http().get(`/api/projects/${alpha}`).set(bearer(value));
      const outside = await http().get(`/api/projects/${beta}`).set(bearer(value));
      const outsideRows = await rowsAfterWrite(1);
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;
      const absent = await http().get(`/api/projects/${missing}`).set(bearer(value));
      const absentRows = await noRowsAfterWrite();

      expect(inside.status).toBe(200);
      expect(outside.status).toBe(404);
      expect(absent.status).toBe(outside.status);
      const withoutCorrelation = (body: Record<string, unknown>) => ({
        ...body,
        correlationId: null,
      });
      expect(withoutCorrelation(absent.body)).toEqual(withoutCorrelation(outside.body));
      expect(sameAnswerHeaders(absent.headers)).toEqual(sameAnswerHeaders(outside.headers));
      expect(outsideRows).toHaveLength(1);
      expectDenied(outsideRows[0]!, outside, {
        tokenId: id,
        reason: 'outside_reach',
        route: 'GET /api/projects/:id',
        projectId: beta,
      });
      expect(absentRows).toEqual([]);
    });

    it('lists the Runs of a Project outside the token reach as outside_reach with the Project id', async () => {
      const alpha = await makeProject('Alpha');
      const beta = await makeProject('Beta');
      const { value, id } = await makeToken([alpha]);
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      const outside = await http().get(`/api/projects/${beta}/runs`).set(bearer(value));

      expect(outside.status).toBe(404);
      const found = await rowsAfterWrite(1);
      expect(found).toHaveLength(1);
      expectDenied(found[0]!, outside, {
        tokenId: id,
        reason: 'outside_reach',
        route: 'GET /api/projects/:id/runs',
        projectId: beta,
      });
    });

    it('records nothing for a session caller that asks for a missing Project', async () => {
      const answer = await asOperator(
        http().get('/api/projects/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'),
      );

      expect(answer.status).toBe(404);
      expect(await noRowsAfterWrite()).toEqual([]);
    });

    it('records an id that is not a UUID as outside_reach with no Project id, and logs no error', async () => {
      const alpha = await makeProject('Alpha');
      const gone = await makeProject('Gone');
      const { value, id } = await makeToken([alpha, gone]);
      await db().$executeRaw`DELETE FROM projects WHERE id = ${gone}::uuid`;
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;
      const missing = await http().get(`/api/projects/${gone}`).set(bearer(value));
      const logged = vi.spyOn(Logger.prototype, 'error');
      try {
        const odd = await http().get('/api/projects/not-a-uuid').set(bearer(value));

        expect(odd.status).toBe(404);
        expect(sameAnswerHeaders(odd.headers)).toEqual(sameAnswerHeaders(missing.headers));
        expect({ ...odd.body, correlationId: null }).toEqual({
          ...missing.body,
          correlationId: null,
        });
        const found = await rowsAfterWrite(1);
        expect(found).toHaveLength(1);
        expectDenied(found[0]!, odd, {
          tokenId: id,
          reason: 'outside_reach',
          route: 'GET /api/projects/:id',
        });
        expect(logged).not.toHaveBeenCalled();
      } finally {
        logged.mockRestore();
      }
    });

    it('does not record a 404 for a token that reaches every Project', async () => {
      const { value } = await makeToken('all');
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      const missing = await http()
        .get('/api/projects/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d')
        .set(bearer(value));

      expect(missing.status).toBe(404);
      expect(await noRowsAfterWrite()).toEqual([]);
    });

    it('records a rate-limited token as rate_limited, with the 429 and Retry-After unchanged', async () => {
      const { value, id } = await makeToken('all');
      const redis = new Redis(services.config.redisUrl);
      try {
        await redis.set(`studio:api-token-rate:${id}`, '120', 'PX', 60_000);
      } finally {
        redis.disconnect();
      }
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      const limited = await http().get('/api/projects').set(bearer(value));

      expect(limited.status).toBe(429);
      expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      const found = await rows();
      expect(found).toHaveLength(1);
      expectDenied(found[0]!, limited, {
        tokenId: id,
        reason: 'rate_limited',
        route: 'GET /api/projects',
      });
    });

    it('records an unknown token with no token id and leaves no value, hash or prefix of it anywhere', async () => {
      const value = unknownValue();
      const known = await makeToken('all');
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      const answers = [
        await http().get('/api/projects').set(bearer(value)),
        await http().get('/api/api-tokens').set(bearer(value)),
        await http()
          .get('/api/projects')
          .set(bearer(`${value}x`)),
        await http().get('/api/projects').set(bearer('sat_short')),
        await http().get('/api/projects').set(bearer(known.value)),
      ];

      expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401, 200]);
      const found = await rows();
      expect(found).toHaveLength(4);
      const routes = ['/api/projects', '/api/api-tokens', '/api/projects', '/api/projects'];
      for (const [index, row] of found.entries()) {
        expectDenied(row, answers[index]!, {
          tokenId: null,
          reason: 'unknown_token',
          route: `GET ${routes[index]}`,
        });
      }
      const [dump] = await db().$queryRaw<{ text: string }[]>`
        SELECT coalesce(string_agg(row_to_json(t)::text, ' '), '') AS text FROM api_token_audit t`;
      for (const secret of [
        value,
        sha256(value),
        value.slice(0, 8),
        known.value,
        sha256(known.value),
      ]) {
        expect(dump!.text).not.toContain(secret);
      }
      expect(found.map((row) => row.route).join(' ')).not.toContain('?');
    });

    it('keeps the original status when the audit write fails', async () => {
      const alpha = await makeProject('Alpha');
      const beta = await makeProject('Beta');
      const revoked = await makeToken('all', 'revoked');
      const listed = await makeToken([alpha], 'listed');
      const limited = await makeToken('all', 'limited');
      await asOperator(http().post(`/api/api-tokens/${revoked.id}/revoke`));
      const redis = new Redis(services.config.redisUrl);
      try {
        await redis.set(`studio:api-token-rate:${limited.id}`, '120', 'PX', 60_000);
      } finally {
        redis.disconnect();
      }

      await db().$executeRaw`ALTER TABLE api_token_audit RENAME TO api_token_audit_off`;
      try {
        const denied = await http().get('/api/projects').set(bearer(revoked.value));
        const unknown = await http().get('/api/projects').set(bearer(unknownValue()));
        const outside = await http().get(`/api/projects/${beta}`).set(bearer(listed.value));
        const rateLimited = await http().get('/api/projects').set(bearer(limited.value));

        expect([denied.status, unknown.status, outside.status, rateLimited.status]).toEqual([
          401, 401, 404, 429,
        ]);
        expect(Number(rateLimited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
        expect(denied.body).toMatchObject({ detail: 'Not authenticated.' });
      } finally {
        await db().$executeRaw`ALTER TABLE api_token_audit_off RENAME TO api_token_audit`;
      }
    });

    it('keeps at most 60 denied-request rows per address per minute', async () => {
      const value = unknownValue();

      for (let i = 0; i < 65; i += 1) {
        expect((await http().get('/api/projects').set(bearer(value))).status).toBe(401);
      }

      expect(await rows()).toHaveLength(60);
    });

    it('counts each address on its own and starts a fresh window a minute later', async () => {
      const denials = app.get(ApiTokenDenials, { strict: false });
      const from = (ip: string) => ({ ip, correlationId: 'c', route: 'GET /api/projects' });
      const unknown = { tokenId: null, reason: 'unknown_token' } as const;

      for (let i = 0; i < 70; i += 1) await denials.record(unknown, from('198.51.100.1'));
      await denials.record(unknown, from('198.51.100.2'));

      expect((await rows()).filter((row) => row.ip === '198.51.100.1')).toHaveLength(60);
      expect((await rows()).filter((row) => row.ip === '198.51.100.2')).toHaveLength(1);

      const redis = new Redis(services.config.redisUrl);
      try {
        await redis.pexpire('studio:api-token-audit:denied:198.51.100.1', 1);
        await new Promise((resolve) => setTimeout(resolve, 20));
      } finally {
        redis.disconnect();
      }
      await denials.record(unknown, from('198.51.100.1'));
      expect((await rows()).filter((row) => row.ip === '198.51.100.1')).toHaveLength(61);
    });
  });

  describe('plain successful reads', () => {
    it('write nothing, and only move last used', async () => {
      const project = await makeProject('Alpha');
      const { value } = await makeToken([project]);
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;

      for (const path of ['/api/projects', `/api/projects/${project}`, '/api/runs']) {
        expect((await http().get(path).set(bearer(value))).status).toBe(200);
      }

      expect(await rows()).toEqual([]);
    });
  });

  describe('the history of a token', () => {
    it("lists the token's rows newest first, a page at a time, with the Project name", async () => {
      const alpha = await makeProject('Alpha');
      const { id } = await makeToken('all', 'busy');
      const other = await makeToken('all', 'other');
      await asOperator(http().post(`/api/api-tokens/${other.id}/revoke`));
      await db().$executeRaw`
        INSERT INTO api_token_audit (token_id, project_id, action, result, reason, actor, ip, correlation_id, route, occurred_at)
        SELECT ${id}::uuid, ${alpha}::uuid, 'request.denied', 'denied', 'not_found_or_outside_reach', 'operator', '203.0.113.7', 'c' || n, 'GET /api/projects/:id', now() + (n || ' seconds')::interval
        FROM generate_series(1, 4) AS n`;

      const first = await asOperator(http().get(`/api/api-tokens/${id}/history?limit=3`));
      const second = await asOperator(
        http().get(`/api/api-tokens/${id}/history?limit=3&before=${first.body.nextCursor}`),
      );

      expect(first.status).toBe(200);
      expect(first.headers['cache-control']).toContain('no-store');
      expect(first.body.items.map((item: { correlationId: string }) => item.correlationId)).toEqual(
        ['c4', 'c3', 'c2'],
      );
      expect(first.body.items[0]).toMatchObject({
        action: 'request.denied',
        result: 'denied',
        reason: 'not_found_or_outside_reach',
        project: { id: alpha, name: 'Alpha' },
        ip: '203.0.113.7',
        actor: 'operator',
      });
      expect(second.body.items.map((item: { action: string }) => item.action)).toEqual([
        'request.denied',
        'token.created',
      ]);
      expect(second.body.nextCursor).toBeNull();
      const everything = [...first.body.items, ...second.body.items];
      expect(new Set(everything.map((item: { id: string }) => item.id)).size).toBe(5);
      const foreign = await db().$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM api_token_audit WHERE token_id = ${other.id}::uuid`;
      expect(foreign).toHaveLength(2);
      for (const row of foreign) {
        expect(everything.map((item: { id: string }) => item.id)).not.toContain(row.id);
      }
    });

    it('answers 404 for an unknown token and 400 for a page marker it did not write', async () => {
      const { id } = await makeToken('all');

      const unknown = await asOperator(
        http().get('/api/api-tokens/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d/history'),
      );
      const bad = await asOperator(http().get(`/api/api-tokens/${id}/history?before=junk`));
      const tooMany = await asOperator(http().get(`/api/api-tokens/${id}/history?limit=1000`));

      expect([unknown.status, bad.status, tooMany.status]).toEqual([404, 400, 400]);
    });

    it('is session only: an API token, the worker token and no credential get 401', async () => {
      const { value, id } = await makeToken('all');
      const path = `/api/api-tokens/${id}/history`;

      expect((await http().get(path).set(bearer(value))).status).toBe(401);
      expect((await http().get(path).set(bearer(WORKER_TOKEN))).status).toBe(401);
      expect((await http().get(path)).status).toBe(401);
      expect((await http().get(path).set('Cookie', cookie)).status).toBe(200);
    });

    it('cannot be changed or deleted through any endpoint', async () => {
      const { id } = await makeToken('all');
      const path = `/api/api-tokens/${id}/history`;

      for (const call of [
        asOperator(http().put(path)),
        asOperator(http().patch(path)),
        asOperator(http().delete(path)),
        asOperator(http().post(path)),
        asOperator(http().delete(`/api/api-tokens/${id}`)),
      ]) {
        expect([404, 405]).toContain((await call).status);
      }
      expect(await rows()).toHaveLength(1);
    });
  });

  describe('clean-up', () => {
    it('deletes only rows older than 90 days', async () => {
      const { id } = await makeToken('all');
      await db().$executeRaw`TRUNCATE TABLE api_token_audit`;
      await db().$executeRaw`
        INSERT INTO api_token_audit (token_id, action, result, actor, ip, correlation_id, route, occurred_at)
        SELECT ${id}::uuid, 'request.denied', 'denied', 'operator', '203.0.113.7', 'age-' || days, 'GET /x', now() - (days || ' days')::interval
        FROM unnest(ARRAY[200, 91, 89, 1, 0]) AS days`;
      const store = app.get<ApiTokenAuditStore>(API_TOKEN_AUDIT_STORE, { strict: false });

      const deleted = await new ApiTokenAuditCleanup(store, () => new Date(), 1).run(
        new AbortController().signal,
      );

      expect(deleted).toBe(2);
      expect((await rows()).map((row) => row.correlation_id).sort()).toEqual([
        'age-0',
        'age-1',
        'age-89',
      ]);
    });
  });
});
