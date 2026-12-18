import { createHash, createSecretKey, randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_CONFIG, type AppConfig } from '../platform/config/config.js';
import { DATABASE_CLIENT, type DatabaseClient } from '../platform/database/database.module.js';
import {
  signIn,
  startStudioApp,
  startStudioServices,
  STUDIO_ORIGIN,
  type StudioServices,
} from './studio-test-app.js';

// API tokens as a credential on the Projects reads, over HTTP on the real app (PostgreSQL and
// Redis via Testcontainers). Throwaway tokens generated per run; none is committed.

const WORKER_TOKEN = randomBytes(32).toString('base64');
const CONTROLLER_TOKEN = randomBytes(32).toString('base64');
const digest = (token: string) => createSecretKey(createHash('sha256').update(token).digest());
const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const MISSING_PROJECT = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const NOT_AUTHENTICATED = { detail: 'Not authenticated.' };

describe('API tokens as a credential (PostgreSQL + Redis via Testcontainers)', () => {
  let services: StudioServices;
  let app: INestApplication;
  let switchedOff: INestApplication;
  let cookie: string;

  const db = () => app.get<DatabaseClient>(DATABASE_CLIENT);
  const http = () => request(app.getHttpServer());
  const asOperator = (call: request.Test) => call.set({ Origin: STUDIO_ORIGIN, Cookie: cookie });
  const bearer = (value: string) => ({ Authorization: `Bearer ${value}` });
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
  const lastUsed = async (id: string) => {
    const [row] = await db().$queryRaw<{ last_used_at: Date | null }[]>`
      SELECT last_used_at FROM api_tokens WHERE id = ${id}::uuid`;
    return row!.last_used_at;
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
    await db().$executeRaw`TRUNCATE TABLE api_tokens`;
    await db().$executeRaw`TRUNCATE TABLE projects CASCADE`;
  });

  describe('which token is accepted', () => {
    it('reads the Projects list and one Project with a valid token', async () => {
      const project = await makeProject('Alpha');
      const { value } = await makeToken('all');

      const list = await http().get('/api/projects').set(bearer(value));
      const one = await http().get(`/api/projects/${project}`).set(bearer(value));

      expect(list.status).toBe(200);
      expect(list.body.items.map((item: { id: string }) => item.id)).toEqual([project]);
      expect(one.status).toBe(200);
      expect(one.body.id).toBe(project);
    });

    it('answers every refusal with the same 401 body', async () => {
      const { value, id } = await makeToken('all', 'revoked');
      await db().$executeRaw`UPDATE api_tokens SET revoked_at = now() WHERE id = ${id}::uuid`;
      const expired = await makeToken('all', 'expired');
      await db().$executeRaw`
        UPDATE api_tokens SET expires_at = now() - interval '1 second' WHERE id = ${expired.id}::uuid`;
      const unknown = `sat_${randomBytes(32).toString('base64url')}`;

      const bodies = new Set<string>();
      for (const credential of [value, expired.value, unknown, 'sat_short', `${unknown}x`]) {
        const response = await http().get('/api/projects').set(bearer(credential));
        expect(response.status).toBe(401);
        expect(response.body).toMatchObject(NOT_AUTHENTICATED);
        bodies.add(`${response.body.title}|${response.body.detail}|${response.body.type}`);
      }
      const none = await http().get('/api/projects');
      bodies.add(`${none.body.title}|${none.body.detail}|${none.body.type}`);
      expect(bodies.size).toBe(1);
    });

    it('refuses every token while the switch is off, and still creates and lists tokens', async () => {
      const { value } = await makeToken('all');

      const off = await request(switchedOff.getHttpServer())
        .get('/api/projects')
        .set(bearer(value));
      const created = await request(switchedOff.getHttpServer())
        .post('/api/api-tokens')
        .set({ Origin: STUDIO_ORIGIN, Cookie: cookie })
        .send({ name: 'while off', projects: 'all', expiresAt: inDays(7) });
      const listed = await request(switchedOff.getHttpServer())
        .get('/api/api-tokens')
        .set('Cookie', cookie);

      expect(off.status).toBe(401);
      expect(off.body).toMatchObject(NOT_AUTHENTICATED);
      expect(created.status).toBe(201);
      expect(listed.body.accessEnabled).toBe(false);
      expect((await asOperator(http().get('/api/api-tokens'))).body.accessEnabled).toBe(true);
    });

    it('refuses a token revoked through the API on the very next request', async () => {
      const { value, id } = await makeToken('all', 'to revoke');
      expect((await http().get('/api/projects').set(bearer(value))).status).toBe(200);

      const revoked = await asOperator(http().post(`/api/api-tokens/${id}/revoke`));
      expect(revoked.status).toBe(200);
      expect(revoked.body.status).toBe('revoked');

      const after = await http().get('/api/projects').set(bearer(value));
      expect(after.status).toBe(401);
      expect(after.body).toMatchObject(NOT_AUTHENTICATED);
    });

    it('applies a revocation or an expiry to the very next request', async () => {
      const revoked = await makeToken('all', 'will be revoked');
      const expiring = await makeToken('all', 'will expire');
      expect((await http().get('/api/projects').set(bearer(revoked.value))).status).toBe(200);
      expect((await http().get('/api/projects').set(bearer(expiring.value))).status).toBe(200);

      await db()
        .$executeRaw`UPDATE api_tokens SET revoked_at = now() WHERE id = ${revoked.id}::uuid`;
      await db().$executeRaw`
        UPDATE api_tokens SET expires_at = now() - interval '1 second' WHERE id = ${expiring.id}::uuid`;

      expect((await http().get('/api/projects').set(bearer(revoked.value))).status).toBe(401);
      expect((await http().get('/api/projects').set(bearer(expiring.value))).status).toBe(401);
    });
  });

  describe('reach', () => {
    it('lists only the listed Projects and answers 404 for another, like a missing one', async () => {
      const alpha = await makeProject('Alpha');
      const beta = await makeProject('Beta');
      const { value } = await makeToken([alpha]);

      const list = await http().get('/api/projects').set(bearer(value));
      const inside = await http().get(`/api/projects/${alpha}`).set(bearer(value));
      const outside = await http().get(`/api/projects/${beta}`).set(bearer(value));
      const missing = await http().get(`/api/projects/${MISSING_PROJECT}`).set(bearer(value));
      const operatorMissing = await http()
        .get(`/api/projects/${MISSING_PROJECT}`)
        .set('Cookie', cookie);

      expect(list.body.items.map((item: { id: string }) => item.id)).toEqual([alpha]);
      expect(inside.status).toBe(200);
      expect(outside.status).toBe(404);
      const sameBody = (body: Record<string, unknown>) => ({ ...body, correlationId: undefined });
      expect(sameBody(outside.body)).toEqual(sameBody(missing.body));
      expect(sameBody(outside.body)).toEqual(sameBody(operatorMissing.body));
    });

    it('reaches a Project created after an all-Projects token, and not after a listed one', async () => {
      const alpha = await makeProject('Alpha');
      const everything = await makeToken('all', 'everything');
      const listed = await makeToken([alpha], 'listed');

      const later = await makeProject('Later');

      const all = await http().get(`/api/projects/${later}`).set(bearer(everything.value));
      const some = await http().get(`/api/projects/${later}`).set(bearer(listed.value));
      expect(all.status).toBe(200);
      expect(some.status).toBe(404);
      expect(
        (await http().get('/api/projects').set(bearer(everything.value))).body.items,
      ).toHaveLength(2);
    });

    it('shows the operator session every Project', async () => {
      await makeProject('Alpha');
      await makeProject('Beta');

      const list = await http().get('/api/projects').set('Cookie', cookie);

      expect(list.body.items).toHaveLength(2);
    });
  });

  describe('route classes', () => {
    it('refuses an API token on any other route, and on the token screen routes', async () => {
      const { value } = await makeToken('all');
      const project = await makeProject('Alpha');

      for (const path of [
        '/api/api-tokens',
        '/api/runs/summary',
        '/api/agents/default',
        '/api/providers',
        `/api/projects/${project}/environment-file`,
        `/api/projects/${project}/issues`,
      ]) {
        const response = await http().get(path).set(bearer(value));
        expect(response.status, path).toBe(401);
      }
      const write = await http()
        .post('/api/projects')
        .set({ ...bearer(value) })
        .send({ name: 'Nope' });
      expect(write.status).toBe(401);
    });

    it('refuses the worker and controller tokens on the Projects reads', async () => {
      for (const token of [WORKER_TOKEN, CONTROLLER_TOKEN]) {
        const response = await http().get('/api/projects').set(bearer(token));
        expect(response.status).toBe(401);
      }
    });

    it('refuses an API token on the worker and controller routes', async () => {
      const { value } = await makeToken('all');

      const worker = await http().post('/api/worker/runs/claim').set(bearer(value)).send({});
      const controller = await http()
        .post('/api/controller/operations/claim')
        .set(bearer(value))
        .send({});

      expect(worker.status).toBe(401);
      expect(controller.status).toBe(401);
    });

    it('refuses a session cookie together with an API token, even a valid pair', async () => {
      const { value } = await makeToken('all');

      const response = await http()
        .get('/api/projects')
        .set({ Cookie: cookie, ...bearer(value) });

      expect(response.status).toBe(401);
    });
  });

  describe('the browser Origin check', () => {
    it('answers 401 to a cookie, a junk sat_ bearer and a foreign Origin on a mutation', async () => {
      const response = await http()
        .post('/api/projects')
        .set({ Cookie: cookie, Authorization: 'Bearer sat_junk', Origin: 'https://evil.example' })
        .send({ name: 'Nope' });

      expect(response.status).toBe(401);
    });

    it('needs no Origin for a token, and still needs one for the session on a mutation', async () => {
      const { value } = await makeToken('all');

      const token = await http().get('/api/projects').set(bearer(value));
      const sessionWithout = await http()
        .post('/api/projects')
        .set('Cookie', cookie)
        .send({ name: 'No origin' });
      const sessionWith = await asOperator(http().post('/api/projects')).send({ name: 'Origin' });

      expect(token.status).toBe(200);
      expect(sessionWithout.status).toBe(403);
      expect(sessionWith.status).toBe(201);
    });
  });

  describe('last used', () => {
    it('is set by the first success, then at most once a minute, and never by a failure', async () => {
      const { value, id } = await makeToken('all');
      expect(await lastUsed(id)).toBeNull();
      await http()
        .get('/api/projects')
        .set(bearer(`${value}x`));
      expect(await lastUsed(id)).toBeNull();

      await http().get('/api/projects').set(bearer(value));
      const first = await lastUsed(id);
      expect(first).not.toBeNull();

      await http().get('/api/projects').set(bearer(value));
      expect(await lastUsed(id)).toEqual(first);

      await db().$executeRaw`
        UPDATE api_tokens SET last_used_at = now() - interval '61 seconds' WHERE id = ${id}::uuid`;
      await http().get('/api/projects').set(bearer(value));
      const after = await lastUsed(id);
      expect(after!.getTime()).toBeGreaterThan(Date.now() - 30_000);
      const listed = await asOperator(http().get('/api/api-tokens'));
      expect(listed.body.items[0].lastUsedAt).toBe(after!.toISOString());
    });

    it('is not set by a refused token that is revoked', async () => {
      const { value, id } = await makeToken('all');
      await db().$executeRaw`UPDATE api_tokens SET revoked_at = now() WHERE id = ${id}::uuid`;

      await http().get('/api/projects').set(bearer(value));

      expect(await lastUsed(id)).toBeNull();
    });
  });
  describe('rate limit', () => {
    const LIMIT = 120;
    const hitMany = async (value: string, times: number) => {
      for (let i = 0; i < times; i += 1) {
        const response = await http().get('/api/projects').set(bearer(value));
        expect(response.status).toBe(200);
      }
    };

    it('answers the 121st request in a window with 429 and Retry-After', async () => {
      const { value } = await makeToken('all');
      await hitMany(value, LIMIT);

      const limited = await http().get('/api/projects').set(bearer(value));

      expect(limited.status).toBe(429);
      expect(limited.headers['content-type']).toContain('application/problem+json');
      const wait = Number(limited.headers['retry-after']);
      expect(Number.isInteger(wait)).toBe(true);
      expect(wait).toBeGreaterThanOrEqual(1);
      expect(wait).toBeLessThanOrEqual(60);
    });

    it('leaves another token and the operator session unaffected', async () => {
      const { value } = await makeToken('all', 'busy');
      const other = await makeToken('all', 'quiet');
      await hitMany(value, LIMIT);
      expect((await http().get('/api/projects').set(bearer(value))).status).toBe(429);

      expect((await http().get('/api/projects').set(bearer(other.value))).status).toBe(200);
      for (let i = 0; i < LIMIT + 5; i += 1) {
        expect((await http().get('/api/projects').set('Cookie', cookie)).status).toBe(200);
      }
    });

    it('starts a new window when the counter expires', async () => {
      const { value, id } = await makeToken('all');
      await hitMany(value, LIMIT);
      expect((await http().get('/api/projects').set(bearer(value))).status).toBe(429);

      const redis = new Redis(services.config.redisUrl);
      try {
        const key = `studio:api-token-rate:${id}`;
        expect(await redis.pttl(key)).toBeGreaterThan(0);
        expect(await redis.pttl(key)).toBeLessThanOrEqual(60_000);
        await redis.pexpire(key, 1);
        await new Promise((resolve) => setTimeout(resolve, 20));
      } finally {
        redis.disconnect();
      }

      expect((await http().get('/api/projects').set(bearer(value))).status).toBe(200);
    });

    it('keeps counting across an API restart within the window', async () => {
      const { value } = await makeToken('all');
      await hitMany(value, LIMIT - 20);
      const restarted = await startStudioApp({
        ...app.get<AppConfig>(APP_CONFIG),
        apiTokensEnabled: true,
      });
      try {
        for (let i = 0; i < 20; i += 1) {
          const response = await request(restarted.getHttpServer())
            .get('/api/projects')
            .set(bearer(value));
          expect(response.status).toBe(200);
        }
        const limited = await request(restarted.getHttpServer())
          .get('/api/projects')
          .set(bearer(value));
        expect(limited.status).toBe(429);
      } finally {
        await restarted.close();
      }
    });

    it('repairs a counter that lost its expiry, so the window ends', async () => {
      const { value, id } = await makeToken('all');
      await hitMany(value, 1);
      const redis = new Redis(services.config.redisUrl);
      try {
        const key = `studio:api-token-rate:${id}`;
        await redis.persist(key);
        expect(await redis.pttl(key)).toBe(-1);

        await hitMany(value, 1);

        const left = await redis.pttl(key);
        expect(left).toBeGreaterThan(0);
        expect(left).toBeLessThanOrEqual(60_000);
      } finally {
        redis.disconnect();
      }
    });

    it('answers 503, never unlimited access, when Redis is down', async () => {
      const { value } = await makeToken('all');
      const down = await startStudioApp(
        {
          ...app.get<AppConfig>(APP_CONFIG),
          apiTokensEnabled: true,
          redisUrl: 'redis://127.0.0.1:1',
        },
        { queue: { startWorkers: false } },
      );
      try {
        const response = await request(down.getHttpServer())
          .get('/api/projects')
          .set(bearer(value));

        expect(response.status).toBe(503);
      } finally {
        await down.close();
      }
    });

    it('does not record a rejected request as a use', async () => {
      const { value, id } = await makeToken('all');
      await hitMany(value, LIMIT);
      await db().$executeRaw`
        UPDATE api_tokens SET last_used_at = now() - interval '5 minutes' WHERE id = ${id}::uuid`;
      const before = await lastUsed(id);

      expect((await http().get('/api/projects').set(bearer(value))).status).toBe(429);

      expect(await lastUsed(id)).toEqual(before);
    });

    it('logs a hit with the token prefix and route, never the value', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      try {
        const { value } = await makeToken('all');
        await hitMany(value, LIMIT);
        await http().get('/api/projects?secret=1').set(bearer(value));

        const lines = warn.mock.calls.map((call) => String(call[0]));
        const hit = lines.filter((line) => line.includes('rate limit'));
        expect(hit).toHaveLength(1);
        expect(hit[0]).toContain(value.slice(0, 8));
        expect(hit[0]).toContain('GET /api/projects');
        expect(hit[0]).not.toContain(value);
        expect(hit[0]).not.toContain('secret');
      } finally {
        warn.mockRestore();
      }
    });
  });
});
