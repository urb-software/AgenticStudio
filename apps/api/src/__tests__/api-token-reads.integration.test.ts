import { createHash, createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DATABASE_CLIENT, type DatabaseClient } from '../platform/database/database.module.js';
import {
  signIn,
  startStudioApp,
  startStudioServices,
  STUDIO_ORIGIN,
  type StudioServices,
} from './studio-test-app.js';

// The read endpoints an API token may call (Runs, the Run log and its stream, Preview status and
// the agent, workflow and skill lists), over HTTP on the real app (PostgreSQL and Redis via
// Testcontainers). Throwaway values generated per run; none is committed.

const WORKER_TOKEN = randomBytes(32).toString('base64');
const WORKER_TOKEN_DIGEST = createSecretKey(createHash('sha256').update(WORKER_TOKEN).digest());
const WORKER = randomUUID();
const DAY = 86_400_000;
const MISSING = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const TOO_MANY_STREAMS = 'urn:agentic-studio:problem:too-many-log-streams';
const NOT_AUTHENTICATED = { detail: 'Not authenticated.' };
/** The streams one API token may hold open. */
const PER_TOKEN = 5;
/** The total here: one more than a token may hold, so a second token can show the total. */
const TOTAL = 6;

/** What two answers must share to be "the same 404": everything but the correlation id. */
const sameBody = (body: Record<string, unknown>) => ({ ...body, correlationId: undefined });

describe('API token reads (PostgreSQL + Redis via Testcontainers)', () => {
  let services: StudioServices;
  let app: INestApplication;
  let cookie: string;
  let baseUrl: string;

  const db = () => app.get<DatabaseClient>(DATABASE_CLIENT);
  const http = () => request(app.getHttpServer());
  const asOperator = (call: request.Test) => call.set({ Origin: STUDIO_ORIGIN, Cookie: cookie });
  const bearer = (value: string) => ({ Authorization: `Bearer ${value}` });
  const get = (path: string, token: string) => http().get(path).set(bearer(token));

  const makeToken = async (projects: 'all' | string[]) => {
    const response = await asOperator(http().post('/api/api-tokens')).send({
      name: `t-${randomBytes(4).toString('hex')}`,
      projects,
      expiresAt: new Date(Date.now() + 30 * DAY).toISOString(),
    });
    expect(response.status).toBe(201);
    return { value: response.body.value as string, id: response.body.id as string };
  };

  /** A Project with a ready Repository (test setup). */
  async function makeProject(): Promise<string> {
    const name = `Project ${randomUUID()}`;
    const [project] = await db().$queryRaw<{ id: string }[]>`
      INSERT INTO projects (name, name_normalized) VALUES (${name}, ${name.toLowerCase()})
      RETURNING id`;
    const path = `git.example.test/acme/${project!.id}`;
    await db().$executeRaw`
      INSERT INTO repositories
        (project_id, url, url_normalized, integration_branch, state, head_sha, last_fetched_at)
      VALUES (${project!.id}::uuid, ${`https://${path}.git`}, ${path}, 'dev', 'ready',
              ${randomBytes(20).toString('hex')}, now())`;
    return project!.id;
  }
  const startRun = async (projectId: string) => {
    const started = await asOperator(http().post(`/api/projects/${projectId}/runs`)).send({
      task: 'Add a health check',
      provider: 'codex',
    });
    expect(started.status).toBe(201);
    return started.body.id as string;
  };
  const worker = (path: string, body: object) =>
    http()
      .post(`/api/worker/runs/${path}`)
      .set('Authorization', `Bearer ${WORKER_TOKEN}`)
      .send(body);
  /** The first Run of the Project, claimed and running, with two stored events. */
  async function runningRun(projectId: string): Promise<string> {
    const runId = await startRun(projectId);
    expect((await worker('claim', { workerId: WORKER })).body.runId).toBe(runId);
    expect((await worker(`${runId}/state`, { workerId: WORKER, state: 'running' })).status).toBe(
      204,
    );
    const events = [1, 2, 3].map((seq) => ({
      seq,
      at: '2026-12-18T12:00:00.000Z',
      stepIndex: 1,
      kind: 'output',
      text: `line ${seq}`,
    }));
    expect((await worker(`${runId}/events`, { workerId: WORKER, events })).status).toBe(204);
    return runId;
  }

  /** Opens a live stream with `token`; resolves once the answer's headers are in. */
  async function openStream(runId: string, token: string) {
    const abort = new AbortController();
    const response = await fetch(`${baseUrl}/api/runs/${runId}/events/stream`, {
      headers: bearer(token),
      signal: abort.signal,
    });
    return { response, close: () => abort.abort() };
  }

  beforeAll(async () => {
    services = await startStudioServices();
    app = await startStudioApp(
      { ...services.config, workerToken: WORKER_TOKEN_DIGEST, apiTokensEnabled: true },
      { executions: { logKeepAliveMs: 200, logStreamLimits: { perSession: 2, total: TOTAL } } },
    );
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    cookie = await signIn(app);
  });

  afterAll(async () => {
    await app?.close();
    await services?.stop();
  });

  beforeEach(async () => {
    await db().$executeRaw`TRUNCATE TABLE api_tokens`;
    await db().$executeRaw`TRUNCATE TABLE projects CASCADE`;
    const status = await http()
      .post('/api/worker/status')
      .set('Authorization', `Bearer ${WORKER_TOKEN}`)
      .send({ workerId: WORKER, runner: 'cli', providers: { claude_code: true, codex: true } });
    expect(status.status).toBe(204);
  });

  describe('Runs, the Run log and Preview status, in reach', () => {
    it('lists, reads and logs the Runs of a listed Project, and reads its Preview status', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      const { value } = await makeToken([alpha]);

      const all = await get('/api/runs', value);
      const mine = await get(`/api/projects/${alpha}/runs`, value);
      const one = await get(`/api/runs/${runId}`, value);
      const log = await get(`/api/runs/${runId}/events`, value);
      const preview = await get(`/api/projects/${alpha}/preview`, value);

      expect(all.status).toBe(200);
      expect(all.body.map((run: { id: string }) => run.id)).toEqual([runId]);
      expect(mine.body.map((run: { id: string }) => run.id)).toEqual([runId]);
      expect(one.status).toBe(200);
      expect(one.body).toMatchObject({ id: runId, projectId: alpha });
      expect(log.body.events.map((stored: { seq: number }) => stored.seq)).toEqual([1, 2, 3]);
      expect(preview.status).toBe(200);
      expect(preview.body.state).toBe('not_configured');
    });

    it('pages the log of a Run in reach with the same cursors as the session', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      const { value } = await makeToken([alpha]);

      const first = await get(`/api/runs/${runId}/events?limit=2`, value);
      const rest = await get(`/api/runs/${runId}/events?after=${first.body.next}`, value);
      const session = await http().get(`/api/runs/${runId}/events?limit=2`).set('Cookie', cookie);

      expect(first.body.events.map((stored: { seq: number }) => stored.seq)).toEqual([1, 2]);
      expect(first.body.next).toBe(2);
      expect(rest.body.events.map((stored: { seq: number }) => stored.seq)).toEqual([3]);
      expect(rest.body).not.toHaveProperty('next');
      expect(first.body).toEqual(session.body);
    });

    it('streams the log of a finished Run in reach to its end', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      await worker(`${runId}/state`, {
        workerId: WORKER,
        state: 'succeeded',
        delivery: { outcome: 'none' },
      });
      const { value } = await makeToken('all');

      const { response } = await openStream(runId, value);
      const body = await response.text();

      expect(response.status).toBe(200);
      expect(body).toContain('data: ');
      expect(body.endsWith('event: end\ndata: {}\n\n')).toBe(true);
    });

    it('reads a Project created after an all-Projects token', async () => {
      const { value } = await makeToken('all');
      const later = await makeProject();
      const runId = await runningRun(later);

      expect((await get(`/api/runs/${runId}`, value)).status).toBe(200);
      expect((await get('/api/runs', value)).body).toHaveLength(1);
    });
  });

  describe('outside the reach', () => {
    it('answers 404 with the body of a missing Run or Project, and leaves the Runs out of lists', async () => {
      const alpha = await makeProject();
      const beta = await makeProject();
      const mineId = await runningRun(alpha);
      const hiddenId = await startRun(beta);
      const { value } = await makeToken([alpha]);

      const list = await get('/api/runs', value);
      expect(list.body.map((run: { id: string }) => run.id)).toEqual([mineId]);

      for (const [outside, missing] of [
        [`/api/runs/${hiddenId}`, `/api/runs/${MISSING}`],
        [`/api/runs/${hiddenId}/events`, `/api/runs/${MISSING}/events`],
        [`/api/runs/${hiddenId}/events/stream`, `/api/runs/${MISSING}/events/stream`],
        [`/api/projects/${beta}/runs`, `/api/projects/${MISSING}/runs`],
        [`/api/projects/${beta}/preview`, `/api/projects/${MISSING}/preview`],
      ] as const) {
        const hidden = await get(outside, value);
        const absent = await get(missing, value);
        expect(hidden.status, outside).toBe(404);
        expect(sameBody(hidden.body), outside).toEqual(sameBody(absent.body));
        const operatorAbsent = await http().get(missing).set('Cookie', cookie);
        expect(sameBody(hidden.body), outside).toEqual(sameBody(operatorAbsent.body));
      }
    });

    it('lists nothing for a token whose Projects have no Run, and every Run to the session', async () => {
      const alpha = await makeProject();
      const beta = await makeProject();
      await runningRun(alpha);
      const { value } = await makeToken([beta]);

      expect((await get('/api/runs', value)).body).toEqual([]);
      expect((await get(`/api/projects/${beta}/runs`, value)).body).toEqual([]);
      expect((await http().get('/api/runs').set('Cookie', cookie)).body).toHaveLength(1);
    });
  });

  describe('the agent, workflow and skill lists', () => {
    it('are readable by a listed-Projects token and by an all-Projects token', async () => {
      const alpha = await makeProject();
      const listed = await makeToken([alpha]);
      const everything = await makeToken('all');

      for (const token of [listed.value, everything.value]) {
        const agents = await get('/api/agents', token);
        const workflows = await get('/api/workflows', token);
        const skills = await get('/api/skills', token);
        expect(agents.status).toBe(200);
        expect(agents.body.agents.length).toBeGreaterThan(0);
        expect(workflows.status).toBe(200);
        expect(skills.status).toBe(200);
        // No definitions Repository here: the Workflow is unknown, but the route is open.
        const unknown = await get('/api/workflows/does-not-exist', token);
        expect(unknown.status).toBe(404);
        expect(unknown.body.type).toBe('urn:agentic-studio:problem:workflow-not-found');
      }
    });
  });

  describe('what stays refused to a token', () => {
    it('answers 401 on GitHub Issue reads, MCP servers, Environment files and every change', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      const { value } = await makeToken('all');

      for (const path of [
        `/api/projects/${alpha}/issues`,
        `/api/projects/${alpha}/issues/1`,
        '/api/mcp/servers',
        `/api/projects/${alpha}/mcp-servers`,
        `/api/projects/${alpha}/environment-file`,
        `/api/projects/${alpha}/repository`,
        '/api/previews',
        `/api/runs/${runId}/diff`,
        `/api/runs/${runId}/merge-review`,
      ]) {
        const response = await get(path, value);
        expect(response.status, path).toBe(401);
        expect(response.body, path).toMatchObject(NOT_AUTHENTICATED);
      }
      for (const [method, path] of [
        ['post', `/api/projects/${alpha}/runs`],
        ['post', `/api/runs/${runId}/cancel`],
        ['post', `/api/runs/${runId}/merge`],
        ['post', `/api/projects/${alpha}/preview/builds`],
        ['put', `/api/projects/${alpha}/environment-file`],
      ] as const) {
        const response = await http()[method](path).set(bearer(value)).send({});
        expect(response.status, `${method} ${path}`).toBe(401);
      }
    });
  });

  describe('live streams', () => {
    it('allows 5 open streams per token, refuses the 6th with 429 and frees a slot on close', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      const { value } = await makeToken('all');

      const open = [];
      for (let index = 0; index < PER_TOKEN; index += 1) {
        const stream = await openStream(runId, value);
        expect(stream.response.status).toBe(200);
        open.push(stream);
      }
      const sixth = await get(`/api/runs/${runId}/events/stream`, value);
      expect(sixth.status).toBe(429);
      expect(sixth.body.type).toBe(TOO_MANY_STREAMS);

      open[0]!.close();
      await expect
        .poll(async () => {
          const again = await openStream(runId, value);
          again.close();
          return again.response.status;
        })
        .toBe(200);
      for (const stream of open) stream.close();
    });

    it('counts a second token apart, and every stream toward the total', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      const first = await makeToken('all');
      const second = await makeToken('all');

      const open = [];
      for (let index = 0; index < PER_TOKEN; index += 1) {
        open.push(await openStream(runId, first.value));
      }
      const other = await openStream(runId, second.value);
      expect(other.response.status).toBe(200);
      open.push(other);
      // The total is TOTAL here: the second token is far below its own 5, yet is refused.
      const refused = await get(`/api/runs/${runId}/events/stream`, second.value);
      expect(refused.status).toBe(429);
      expect(refused.body.type).toBe(TOO_MANY_STREAMS);
      expect(open).toHaveLength(TOTAL);
      for (const stream of open) stream.close();
    });

    it('ends the stream of a token that is revoked while it is open, without `end`', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      const { value, id } = await makeToken('all');
      const { response } = await openStream(runId, value);
      expect(response.status).toBe(200);

      const revoked = await asOperator(http().post(`/api/api-tokens/${id}/revoke`));
      expect(revoked.status).toBe(200);
      // The next check (every 200 ms here) finds the token revoked and closes the stream.
      const body = await Promise.race([
        response.text(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);

      expect(body).not.toBeNull();
      expect(body!.startsWith(': connected')).toBe(true);
      expect(body).not.toContain('event: end');
      expect((await get(`/api/runs/${runId}/events/stream`, value)).status).toBe(401);
    });

    it('ends the stream of a token that expires while it is open', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      const { value, id } = await makeToken('all');
      const { response } = await openStream(runId, value);
      expect(response.status).toBe(200);

      await db().$executeRaw`
        UPDATE api_tokens SET expires_at = now() - interval '1 second' WHERE id = ${id}::uuid`;
      const body = await Promise.race([
        response.text(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);

      expect(body).not.toBeNull();
      expect(body).not.toContain('event: end');
    });

    it('frees the slots of a stream that ended because its token was revoked', async () => {
      const alpha = await makeProject();
      const runId = await runningRun(alpha);
      const revokedOne = await makeToken('all');
      const open = [];
      for (let index = 0; index < PER_TOKEN; index += 1) {
        open.push(await openStream(runId, revokedOne.value));
      }
      await asOperator(http().post(`/api/api-tokens/${revokedOne.id}/revoke`));
      await Promise.all(open.map((stream) => stream.response.text()));

      // The total is free again: a new token can open its own streams.
      const fresh = await makeToken('all');
      const stream = await openStream(runId, fresh.value);
      expect(stream.response.status).toBe(200);
      stream.close();
    });
  });
});
