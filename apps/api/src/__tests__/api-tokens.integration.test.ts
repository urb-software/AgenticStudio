import { createHash, createSecretKey, randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATABASE_CLIENT, type DatabaseClient } from '../platform/database/database.module.js';
import { problemDetailsSchema } from '../platform/http/problem-details.js';
import {
  signIn,
  startStudioApp,
  startStudioServices,
  STUDIO_ORIGIN,
  type StudioServices,
} from './studio-test-app.js';

// API tokens, create and list, over HTTP on the real app (PostgreSQL and Redis via Testcontainers).

const WORKER_TOKEN = randomBytes(32).toString('base64');
const CONTROLLER_TOKEN = randomBytes(32).toString('base64');
const digest = (token: string) => createSecretKey(createHash('sha256').update(token).digest());
const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const UNKNOWN_PROJECT = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

describe('API tokens (PostgreSQL + Redis via Testcontainers)', () => {
  let services: StudioServices;
  let app: INestApplication;
  let cookie: string;

  const db = () => app.get<DatabaseClient>(DATABASE_CLIENT);
  const http = () => request(app.getHttpServer());
  const asOperator = (call: request.Test) => call.set({ Origin: STUDIO_ORIGIN, Cookie: cookie });
  const create = (body: Record<string, unknown>) =>
    asOperator(http().post('/api/api-tokens')).send(body);
  const list = () => http().get('/api/api-tokens').set('Cookie', cookie);
  const makeProject = async (name: string) => {
    const response = await asOperator(http().post('/api/projects')).send({ name });
    expect(response.status).toBe(201);
    return response.body.id as string;
  };

  beforeAll(async () => {
    services = await startStudioServices();
    app = await startStudioApp({
      ...services.config,
      workerToken: digest(WORKER_TOKEN),
      controllerToken: digest(CONTROLLER_TOKEN),
    });
    cookie = await signIn(app);
  });

  afterAll(async () => {
    await app?.close();
    await services?.stop();
  });

  beforeEach(async () => {
    await db().$executeRaw`TRUNCATE TABLE api_tokens`;
    await db().$executeRaw`TRUNCATE TABLE projects CASCADE`;
  });

  describe('who may call it', () => {
    it('answers the operator session, and a created token is not a credential', async () => {
      const created = await create({ name: 'CI', projects: 'all', expiresAt: inDays(30) });
      expect(created.status).toBe(201);
      const apiToken = created.body.value as string;

      const credentials: Record<string, Record<string, string>> = {
        'an API token': { Authorization: `Bearer ${apiToken}` },
        'the worker token': { Authorization: `Bearer ${WORKER_TOKEN}` },
        'the controller token': { Authorization: `Bearer ${CONTROLLER_TOKEN}` },
        'no credential': {},
      };
      for (const [label, headers] of Object.entries(credentials)) {
        const read = await http().get('/api/api-tokens').set(headers);
        expect(read.status, `GET with ${label}`).toBe(401);
        const write = await http()
          .post('/api/api-tokens')
          .set({ Origin: STUDIO_ORIGIN, ...headers })
          .send({ name: 'other', projects: 'all', expiresAt: inDays(30) });
        expect(write.status, `POST with ${label}`).toBe(401);
      }
      expect((await list()).body.items).toHaveLength(1);
    });

    it('refuses a create from another origin even with the session', async () => {
      const response = await http()
        .post('/api/api-tokens')
        .set({ Origin: 'https://evil.example.com', Cookie: cookie })
        .send({ name: 'CI', projects: 'all', expiresAt: inDays(30) });

      expect(response.status).toBe(403);
    });
  });

  describe('creating', () => {
    it('stores the hash and the first 8 characters, never the value', async () => {
      const response = await create({ name: 'CI', projects: 'all', expiresAt: inDays(30) });

      expect(response.status).toBe(201);
      expect(response.headers['cache-control']).toBe('no-store');
      const value = response.body.value as string;
      expect(value).toMatch(/^sat_[A-Za-z0-9_-]{43}$/);
      const [row] = await db().$queryRaw<Record<string, unknown>[]>`
        SELECT row_to_json(t)::text AS json, token_hash, prefix, scope FROM api_tokens t`;
      expect(row!.token_hash).toBe(createHash('sha256').update(value).digest('hex'));
      expect(row!.prefix).toBe(value.slice(0, 8));
      expect(row!.scope).toBe('read');
      expect(String(row!.json)).not.toContain(value);
      expect(response.body).toMatchObject({
        name: 'CI',
        prefix: value.slice(0, 8),
        scope: 'read',
        reach: { kind: 'all' },
        lastUsedAt: null,
        status: 'active',
      });
    });

    it('stores all Projects as a flag with no ids, and listed Projects as their ids', async () => {
      const alpha = await makeProject('Alpha');
      const beta = await makeProject('Beta');

      await create({ name: 'everything', projects: 'all', expiresAt: inDays(30) });
      await create({ name: 'two', projects: [alpha, beta, alpha], expiresAt: inDays(30) });

      const rows = await db().$queryRaw<
        { name: string; all_projects: boolean; project_ids: string[] }[]
      >`SELECT name, all_projects, project_ids::text[] AS project_ids FROM api_tokens ORDER BY name`;
      expect(rows[0]).toEqual({ name: 'everything', all_projects: true, project_ids: [] });
      expect(rows[1]!.all_projects).toBe(false);
      expect([...rows[1]!.project_ids].sort()).toEqual([alpha, beta].sort());
    });

    it('refuses what the Issue lists, each with a reason on its field and nothing stored', async () => {
      const cases: [string, Record<string, unknown>, number, string][] = [
        ['an empty name', { name: '', projects: 'all', expiresAt: inDays(30) }, 400, 'name'],
        ['a blank name', { name: '   ', projects: 'all', expiresAt: inDays(30) }, 400, 'name'],
        ['no expiry', { name: 'a', projects: 'all' }, 400, 'expiresAt'],
        ['a past expiry', { name: 'a', projects: 'all', expiresAt: inDays(-1) }, 400, 'expiresAt'],
        [
          'an expiry over a year',
          { name: 'a', projects: 'all', expiresAt: inDays(366) },
          400,
          'expiresAt',
        ],
        [
          'an expiry that is no date',
          { name: 'a', projects: 'all', expiresAt: 'soon' },
          400,
          'expiresAt',
        ],
        [
          'an empty list of Projects',
          { name: 'a', projects: [], expiresAt: inDays(7) },
          400,
          'projects',
        ],
        ['no Projects', { name: 'a', expiresAt: inDays(7) }, 400, 'projects'],
        [
          'a Project that does not exist',
          { name: 'a', projects: [UNKNOWN_PROJECT], expiresAt: inDays(7) },
          400,
          'projects',
        ],
        [
          'an id that is not a UUID',
          { name: 'a', projects: ['x'], expiresAt: inDays(7) },
          400,
          'projects',
        ],
      ];
      for (const [label, body, status, path] of cases) {
        const response = await create(body);
        expect(response.status, label).toBe(status);
        const problem = problemDetailsSchema.parse(response.body);
        // A bad id in the list is reported at its index, such as projects.0.
        expect(
          problem.errors?.some((error) => error.path === path || error.path.startsWith(`${path}.`)),
          label,
        ).toBe(true);
        expect(problem.errors?.[0]?.message, label).not.toBe('');
      }
      expect((await list()).body.items).toEqual([]);
    });

    it('refuses a field it does not know, such as a scope', async () => {
      const response = await create({
        name: 'a',
        projects: 'all',
        expiresAt: inDays(7),
        scope: 'merge',
      });

      expect(response.status).toBe(400);
    });

    it('refuses a name an active token has, case aside, with a 409 on the name', async () => {
      await create({ name: 'CI', projects: 'all', expiresAt: inDays(30) });

      const response = await create({ name: 'ci', projects: 'all', expiresAt: inDays(30) });

      expect(response.status).toBe(409);
      expect(problemDetailsSchema.parse(response.body).errors?.[0]?.path).toBe('name');
    });

    it('lets an expired token give its name up', async () => {
      await create({ name: 'CI', projects: 'all', expiresAt: inDays(30) });
      await db().$executeRaw`UPDATE api_tokens SET expires_at = now() - interval '1 day'`;

      const response = await create({ name: 'CI', projects: 'all', expiresAt: inDays(30) });

      expect(response.status).toBe(201);
    });

    it('refuses a 21st active token with a 409, and expired tokens do not count', async () => {
      for (let n = 0; n < 20; n += 1) {
        expect(
          (await create({ name: `t${n}`, projects: 'all', expiresAt: inDays(30) })).status,
        ).toBe(201);
      }

      const refused = await create({ name: 'one more', projects: 'all', expiresAt: inDays(30) });

      expect(refused.status).toBe(409);
      expect(problemDetailsSchema.parse(refused.body).detail).toContain('20');
      await db().$executeRaw`
        UPDATE api_tokens SET expires_at = now() - interval '1 day' WHERE name = 't0'`;
      expect(
        (await create({ name: 'one more', projects: 'all', expiresAt: inDays(30) })).status,
      ).toBe(201);
    });

    it('lets two parallel creates at 19 tokens succeed only once, and two of one name only once', async () => {
      for (let n = 0; n < 19; n += 1) {
        await create({ name: `t${n}`, projects: 'all', expiresAt: inDays(30) });
      }

      const parallel = await Promise.all([
        create({ name: 'x', projects: 'all', expiresAt: inDays(30) }),
        create({ name: 'y', projects: 'all', expiresAt: inDays(30) }),
      ]);
      expect(parallel.map((response) => response.status).sort()).toEqual([201, 409]);

      await db().$executeRaw`TRUNCATE TABLE api_tokens`;
      const same = await Promise.all([
        create({ name: 'same', projects: 'all', expiresAt: inDays(30) }),
        create({ name: 'same', projects: 'all', expiresAt: inDays(30) }),
      ]);
      expect(same.map((response) => response.status).sort()).toEqual([201, 409]);
    });
  });

  describe('listing', () => {
    it('lists newest first with the prefix, reach by Project name, expiry and status', async () => {
      const alpha = await makeProject('Alpha');
      await create({ name: 'older', projects: [alpha], expiresAt: inDays(7) });
      await create({ name: 'newer', projects: 'all', expiresAt: inDays(30) });
      await db()
        .$executeRaw`UPDATE api_tokens SET expires_at = now() - interval '1 hour' WHERE name = 'older'`;

      const response = await list();

      expect(response.status).toBe(200);
      expect(response.body.items).toEqual([
        expect.objectContaining({
          name: 'newer',
          scope: 'read',
          reach: { kind: 'all' },
          lastUsedAt: null,
          status: 'active',
          prefix: expect.stringMatching(/^sat_/),
        }),
        expect.objectContaining({
          name: 'older',
          reach: { kind: 'listed', projects: [{ id: alpha, name: 'Alpha' }] },
          status: 'expired',
        }),
      ]);
      expect(response.body.items[0]).not.toHaveProperty('value');
      expect(response.body.items[0]).not.toHaveProperty('tokenHash');
    });

    it('leaves a deleted Project out of the reach', async () => {
      const alpha = await makeProject('Alpha');
      const beta = await makeProject('Beta');
      await create({ name: 'two', projects: [alpha, beta], expiresAt: inDays(7) });
      await db().$executeRaw`DELETE FROM projects WHERE id = ${alpha}::uuid`;

      const { items } = (await list()).body;

      expect(items[0].reach).toEqual({ kind: 'listed', projects: [{ id: beta, name: 'Beta' }] });
    });
  });

  describe('the value never leaks', () => {
    it('appears only in the create response, not in a later answer, the database or any output', async () => {
      const written: string[] = [];
      const capture = (chunk: unknown) => {
        written.push(typeof chunk === 'string' ? chunk : String(Buffer.from(chunk as Uint8Array)));
        return true;
      };
      const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(capture);
      const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(capture);
      const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
          written.push(args.map(String).join(' '));
        }),
      );
      const answers: string[] = [];
      let value = '';
      try {
        const created = await create({ name: 'CI', projects: 'all', expiresAt: inDays(30) });
        value = created.body.value as string;
        const refusals = [
          await create({ name: 'CI', projects: 'all', expiresAt: inDays(30) }),
          await create({ name: '', projects: [UNKNOWN_PROJECT], expiresAt: inDays(-1) }),
          await http()
            .get('/api/api-tokens')
            .set({ Authorization: `Bearer ${value}` }),
          await http()
            .post('/api/api-tokens')
            .set({ Origin: STUDIO_ORIGIN, Authorization: `Bearer ${value}` })
            .send({ name: 'x', projects: 'all', expiresAt: inDays(30) }),
          await list(),
        ];
        answers.push(
          ...refusals.map(
            (response) => `${JSON.stringify(response.body)}${JSON.stringify(response.headers)}`,
          ),
        );
      } finally {
        stdout.mockRestore();
        stderr.mockRestore();
        consoleSpies.forEach((spy) => spy.mockRestore());
      }

      expect(value).toMatch(/^sat_/);
      for (const answer of answers) expect(answer).not.toContain(value);
      expect(written.join('\n')).not.toContain(value);
      const [row] = await db().$queryRaw<{ json: string }[]>`
        SELECT row_to_json(t)::text AS json FROM api_tokens t`;
      expect(row!.json).not.toContain(value);
    });
  });
});
