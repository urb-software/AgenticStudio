import { createHash, createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DATABASE_CLIENT, type DatabaseClient } from '../platform/database/database.module.js';
import { problemDetailsSchema } from '../platform/http/problem-details.js';
import {
  signIn,
  startStudioApp,
  startStudioServices,
  STUDIO_ORIGIN,
  type StudioServices,
} from './studio-test-app.js';

// Reading a Project's Issues and starting a Run from one, over HTTP on the real app (PostgreSQL
// and Redis via Testcontainers); only an agent worker reads, and nothing starts without the
// operator's start.

// A throwaway worker token generated per run; no token is committed.
const WORKER_TOKEN = randomBytes(32).toString('base64');
const WORKER_TOKEN_DIGEST = createSecretKey(createHash('sha256').update(WORKER_TOKEN).digest());
const LIMITS = { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 20 };
const PROBLEM = {
  projectNotFound: 'urn:agentic-studio:problem:project-not-found',
  issuesNotAvailable: 'urn:agentic-studio:problem:issues-not-available',
};
const TOKEN = `ghp_${'a1B2'.repeat(9)}`;

function expectProblem(response: request.Response, status: number, type?: string) {
  expect(response.status).toBe(status);
  expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(problemDetailsSchema.safeParse(response.body).success).toBe(true);
  if (type) expect(response.body.type).toBe(type);
}

describe('Project Issues API (PostgreSQL + Redis via Testcontainers)', () => {
  let services: StudioServices;
  let app: INestApplication;
  let cookie: string;
  const W1 = randomUUID();

  const db = () => app.get<DatabaseClient>(DATABASE_CLIENT);
  const http = () => request(app.getHttpServer());
  const operator = { Origin: STUDIO_ORIGIN };
  const asWorker = (path: string, body: object) =>
    http().post(`/api/worker/${path}`).set('Authorization', `Bearer ${WORKER_TOKEN}`).send(body);
  const list = (projectId: string, query = '') =>
    http().get(`/api/projects/${projectId}/issues${query}`).set('Cookie', cookie);
  const one = (projectId: string, number: string | number) =>
    http().get(`/api/projects/${projectId}/issues/${number}`).set('Cookie', cookie);
  const start = (projectId: string, body: object) =>
    http()
      .post(`/api/projects/${projectId}/runs`)
      .set({ ...operator, Cookie: cookie })
      .send({ task: 'Fix the login', provider: 'claude_code', ...body });
  const getRun = (runId: string) => http().get(`/api/runs/${runId}`).set('Cookie', cookie);
  const connectWorker = async () => {
    const status = await asWorker('status', {
      workerId: W1,
      runner: 'cli',
      providers: { claude_code: true, codex: true },
    });
    expect(status.status).toBe(204);
  };

  async function project(url?: string) {
    const name = `Shop ${randomUUID()}`;
    const [row] = await db().$queryRaw<{ id: string }[]>`
      INSERT INTO projects (name, name_normalized) VALUES (${name}, ${name.toLowerCase()})
      RETURNING id`;
    const remote = url ?? `https://github.com/acme/${row!.id}.git`;
    await db().$executeRaw`
      INSERT INTO repositories
        (project_id, url, url_normalized, integration_branch, state, head_sha, last_fetched_at)
      VALUES (${row!.id}::uuid, ${remote}, ${remote.slice(8, -4)}, 'dev', 'ready',
              ${randomBytes(20).toString('hex')}, now())`;
    return { id: row!.id, remote };
  }

  /** Asks, lets W1 claim the lookups and answer with `result`; returns what it was handed. */
  async function answered(
    projectId: string,
    ask: () => request.Test,
    result: object,
    kind: string,
  ) {
    expect((await ask()).body.state).toBe('loading');
    const claimed = await asWorker('lookups/claim', { workerId: W1 });
    expect(claimed.status).toBe(200);
    expect(claimed.body).toHaveLength(1);
    expect(claimed.body[0]).toMatchObject({ kind, projectId });
    const sent = await asWorker(`lookups/${claimed.body[0].id}/result`, {
      workerId: W1,
      ok: true,
      kind,
      result,
    });
    expect(sent.status).toBe(204);
    return claimed.body[0] as Record<string, unknown>;
  }

  const issueAnswer = (projectId: string, patch: object = {}) => ({
    number: 12,
    title: 'Fix the login',
    body: 'It breaks on **Safari**.\n\n```\nEND\n```',
    bodyCut: false,
    url: `https://github.com/acme/${projectId}/issues/12`,
    comments: [],
    commentsCut: false,
    ...patch,
  });

  beforeAll(async () => {
    services = await startStudioServices();
    app = await startStudioApp({
      ...services.config,
      workerToken: WORKER_TOKEN_DIGEST,
      workerLeaseSeconds: 60,
      runLimits: LIMITS,
    });
    cookie = await signIn(app);
  });

  afterAll(async () => {
    await app?.close();
    await services?.stop();
  });

  beforeEach(async () => {
    // Test isolation only; CASCADE also empties runs and the lookups.
    await db().$executeRaw`TRUNCATE TABLE projects CASCADE`;
    await db().$executeRaw`TRUNCATE TABLE run_lease_renewals`;
    await connectWorker();
  });

  describe('the list', () => {
    it('records a lookup, answers loading, then the Issues a worker read, as plain data', async () => {
      const { id, remote } = await project();
      const summary = {
        number: 12,
        title: `Fix the login <b>${TOKEN}</b>`,
        labels: ['bug', TOKEN],
        updatedAt: '2026-12-01T10:00:00.000Z',
      };

      const handed = await answered(id, () => list(id), { issues: [summary] }, 'issue_list');

      expect(handed).toEqual({
        id: expect.any(String),
        kind: 'issue_list',
        projectId: id,
        repository: { remoteUrl: remote },
      });
      const ready = await list(id);
      expect(ready.status).toBe(200);
      expect(ready.body.state).toBe('ready');
      expect(ready.body.issues).toHaveLength(1);
      expect(ready.body.issues[0]).toMatchObject({ number: 12, updatedAt: summary.updatedAt });
      expect(JSON.stringify(ready.body)).not.toContain(TOKEN);
      // The second read is the stored answer, not a new request.
      expect((await asWorker('lookups/claim', { workerId: W1 })).status).toBe(204);
    });

    it('asks for a search text of its own, trimmed, and hands it to the worker', async () => {
      const { id } = await project();

      const handed = await answered(
        id,
        () => list(id, '?query=%20login%20'),
        { issues: [] },
        'issue_list',
      );

      expect(handed).toMatchObject({ search: 'login' });
      expect((await list(id, '?query=login')).body).toMatchObject({ state: 'ready', issues: [] });
      expect((await list(id)).body.state).toBe('loading');
    });

    it('says why when the worker cannot read, with the reason redacted', async () => {
      const { id } = await project();
      expect((await list(id)).body.state).toBe('loading');
      const claimed = await asWorker('lookups/claim', { workerId: W1 });
      await asWorker(`lookups/${claimed.body[0].id}/result`, {
        workerId: W1,
        ok: false,
        code: 'failed',
        error: `GitHub answered 403 for ${TOKEN}. Check the token.`,
      });

      const failed = await list(id);

      expect(failed.body).toMatchObject({ state: 'failed', issues: [] });
      expect(failed.body.reason).toContain('403');
      expect(failed.body.reason).not.toContain(TOKEN);
    });

    it('refuses an unknown project, a repository not on GitHub, and a bad search text', async () => {
      expectProblem(await list(randomUUID()), 404, PROBLEM.projectNotFound);
      expectProblem(await list('not-a-uuid'), 404, PROBLEM.projectNotFound);
      const other = await project('https://gitlab.com/acme/shop.git');
      const refused = await list(other.id);
      expectProblem(refused, 409, PROBLEM.issuesNotAvailable);
      expect(refused.body.reason).toBe('not_github');
      const { id } = await project();
      expectProblem(await list(id, `?query=${'x'.repeat(257)}`), 422);
      expect((await asWorker('lookups/claim', { workerId: W1 })).status).toBe(204);
    });

    it('is for the operator only', async () => {
      const { id } = await project();

      expect((await http().get(`/api/projects/${id}/issues`)).status).toBe(401);
      expect((await http().get(`/api/projects/${id}/issues/1`)).status).toBe(401);
      expect(
        (
          await http()
            .get(`/api/projects/${id}/issues`)
            .set('Authorization', `Bearer ${WORKER_TOKEN}`)
        ).status,
      ).toBe(401);
    });
  });

  describe('one Issue', () => {
    it('hands the number to the worker and answers the Issue as redacted text', async () => {
      const { id } = await project();

      const handed = await answered(
        id,
        () => one(id, 12),
        issueAnswer(id, { title: `Rotate ${TOKEN}`, body: `Key ${TOKEN}\r\nmore` }),
        'issue',
      );

      expect(handed).toMatchObject({ kind: 'issue', number: 12 });
      expect(handed).not.toHaveProperty('search');
      const ready = await one(id, 12);
      expect(ready.status).toBe(200);
      expect(ready.body).toMatchObject({
        state: 'ready',
        issue: { number: 12, bodyCut: false, url: `https://github.com/acme/${id}/issues/12` },
      });
      expect(JSON.stringify(ready.body)).not.toContain(TOKEN);
      expect(ready.body.issue.body).not.toContain('\r');
    });

    it('refuses a number that is not a positive whole number up to 2147483647', async () => {
      const { id } = await project();

      for (const number of ['0', '-1', '1.5', 'abc', '2147483648', '00012']) {
        expectProblem(await one(id, number), 422);
      }
      expect((await one(id, 2147483647)).body.state).toBe('loading');
    });

    it('fails the lookup when the answer is an Issue of another repository', async () => {
      const { id } = await project();

      await answered(
        id,
        () => one(id, 12),
        issueAnswer(id, { url: 'https://github.com/other/repo/issues/12' }),
        'issue',
      );

      expect((await one(id, 12)).body).toMatchObject({ state: 'failed', issue: null });
    });
    it('fails the lookup when the answer is another Issue than the one asked for', async () => {
      const { id } = await project();

      await answered(
        id,
        () => one(id, 12),
        issueAnswer(id, { number: 13, url: `https://github.com/acme/${id}/issues/13` }),
        'issue',
      );

      expect((await one(id, 12)).body).toMatchObject({ state: 'failed', issue: null });
    });

    it('asks again on refresh=1 although a failure is still shown', async () => {
      const { id } = await project();
      expect((await one(id, 12)).body.state).toBe('loading');
      const claimed = await asWorker('lookups/claim', { workerId: W1 });
      await asWorker(`lookups/${claimed.body[0].id}/result`, {
        workerId: W1,
        ok: false,
        code: 'failed',
        error: 'No permission.',
      });
      expect((await one(id, 12)).body.state).toBe('failed');

      expect(
        (await http().get(`/api/projects/${id}/issues/12?refresh=1`).set('Cookie', cookie)).body
          .state,
      ).toBe('loading');
      expectProblem(
        await http().get(`/api/projects/${id}/issues/12?refresh=2`).set('Cookie', cookie),
        422,
      );
    });
  });

  describe('starting a Run from an Issue', () => {
    async function chosen(projectId: string) {
      await answered(projectId, () => one(projectId, 12), issueAnswer(projectId), 'issue');
    }

    it('records the Issue as read, keeps the operator Task, and gives the claim its number', async () => {
      const { id } = await project();
      await chosen(id);

      const started = await start(id, {
        task: 'Fix the login\n\nMy own edit.',
        issue: { number: 12 },
      });

      expect(started.status).toBe(201);
      const run = (await getRun(started.body.id)).body;
      expect(run.issue).toEqual({
        number: 12,
        title: 'Fix the login',
        url: `https://github.com/acme/${id}/issues/12`,
        comments: { count: 0, authors: [] },
      });
      expect(run.task).toBe('Fix the login\n\nMy own edit.');
      const claimed = await asWorker('runs/claim', { workerId: W1 });
      expect(claimed.status).toBe(200);
      expect(claimed.body.issue).toEqual({ number: 12 });
      expect(claimed.body.task).toBe('Fix the login\n\nMy own edit.');
    });

    it('takes title and link from the stored answer, and a request cannot name them', async () => {
      const { id } = await project();
      await chosen(id);

      expectProblem(
        await start(id, { issue: { number: 12, title: 'Forged', url: 'https://evil.test/' } }),
        422,
      );
      const started = await start(id, { issue: { number: 12 } });
      expect((await getRun(started.body.id)).body.issue.title).toBe('Fix the login');
    });

    it('refuses an Issue Studio has not read, starting nothing', async () => {
      const { id } = await project();

      const refused = await start(id, { issue: { number: 99 } });

      expectProblem(refused, 422);
      expect(refused.body.errors).toEqual([expect.objectContaining({ path: 'issue' })]);
      expect(await db().run.count()).toBe(0);
    });

    it('does not take an Issue read for another Project', async () => {
      const first = await project();
      const second = await project();
      await chosen(first.id);

      expectProblem(await start(second.id, { issue: { number: 12 } }), 422);
    });

    it('leaves a Run started without an Issue as it was', async () => {
      const { id } = await project();
      await chosen(id);

      const started = await start(id, {});

      const run = (await getRun(started.body.id)).body;
      expect(run.issue).toBeNull();
      const claimed = await asWorker('runs/claim', { workerId: W1 });
      expect(claimed.body).not.toHaveProperty('issue');
    });

    describe('with comments of the Issue', () => {
      const comment = (id: string, author: string, body = `Comment ${id}`) => ({
        id,
        author,
        createdAt: '2026-12-01T10:00:00.000Z',
        body,
        bodyCut: false,
      });
      async function chosenWithComments(projectId: string) {
        await answered(
          projectId,
          () => one(projectId, 12),
          issueAnswer(projectId, {
            comments: [
              comment('101', 'octo', `We decided on A. ${TOKEN}`),
              comment('102', 'hubot'),
              comment('103', 'octo'),
            ],
            commentsCut: true,
          }),
          'issue',
        );
      }

      it('answers the comments redacted, as text, with whether older ones were left out', async () => {
        const { id } = await project();
        await chosenWithComments(id);

        const ready = await one(id, 12);

        expect(ready.body.issue.comments.map((entry: { id: string }) => entry.id)).toEqual([
          '101',
          '102',
          '103',
        ]);
        expect(ready.body.issue.commentsCut).toBe(true);
        expect(JSON.stringify(ready.body)).not.toContain(TOKEN);
      });

      it('answers the Issue with a reason when the worker could not read the comments', async () => {
        const { id } = await project();
        await answered(
          id,
          () => one(id, 12),
          issueAnswer(id, { commentsFailed: { reason: 'GitHub answered 403.' } }),
          'issue',
        );

        const ready = await one(id, 12);

        expect(ready.body.issue).toMatchObject({
          comments: [],
          commentsFailed: { reason: 'GitHub answered 403.' },
        });
      });

      it('records how many comments were added and by whom, never their text', async () => {
        const { id } = await project();
        await chosenWithComments(id);

        const started = await start(id, {
          task: 'Fix the login\n\nMy own edit.',
          issue: { number: 12, commentIds: ['103', '102', '101'] },
        });

        expect(started.status).toBe(201);
        const run = (await getRun(started.body.id)).body;
        expect(run.issue.comments).toEqual({ count: 3, authors: ['octo', 'hubot'] });
        expect(run.task).toBe('Fix the login\n\nMy own edit.');
        const [row] = await db().$queryRaw<{ n: number; authors: unknown }[]>`
          SELECT issue_comment_count AS n, issue_comment_authors AS authors
          FROM runs WHERE id = ${started.body.id}::uuid`;
        expect(row).toEqual({ n: 3, authors: ['octo', 'hubot'] });
        const claimed = await asWorker('runs/claim', { workerId: W1 });
        expect(claimed.body.issue).toEqual({ number: 12 });
      });

      it('records no comments for a Run started from an Issue without choosing any', async () => {
        const { id } = await project();
        await chosenWithComments(id);

        const started = await start(id, { issue: { number: 12 } });

        expect((await getRun(started.body.id)).body.issue.comments).toEqual({
          count: 0,
          authors: [],
        });
      });

      it('refuses an id that is not among the comments Studio read, a repeated id, and starts nothing', async () => {
        const { id } = await project();
        await chosenWithComments(id);

        for (const commentIds of [['999'], ['101', '101'], ['101', '999']]) {
          const refused = await start(id, { issue: { number: 12, commentIds } });
          expectProblem(refused, 422);
          expect(refused.body.errors).toEqual([
            expect.objectContaining({ path: expect.stringMatching(/^issue\.commentIds/) }),
          ]);
        }
        expect(await db().run.count()).toBe(0);
      });

      it('refuses ids of an Issue that was not read, and an author named in the request', async () => {
        const { id } = await project();
        await chosenWithComments(id);

        expectProblem(await start(id, { issue: { number: 99, commentIds: ['101'] } }), 422);
        expectProblem(
          await start(id, { issue: { number: 12, commentIds: ['101'], authors: ['mallory'] } }),
          422,
        );
        expect(await db().run.count()).toBe(0);
      });
    });

    it('keeps the Run issue when the Issue is read again or the lookups are cleaned up', async () => {
      const { id } = await project();
      await chosen(id);
      const started = await start(id, { issue: { number: 12 } });

      await db().$executeRaw`DELETE FROM project_lookups`;

      expect((await getRun(started.body.id)).body.issue).toMatchObject({ number: 12 });
      const [row] = await db().$queryRaw<{ issue_number: number }[]>`
        SELECT issue_number FROM runs WHERE id = ${started.body.id}::uuid`;
      expect(row!.issue_number).toBe(12);
    });
  });

  describe('a Project reconnected to another repository', () => {
    /** What `connect` leaves: the Project's repository row names another address. */
    async function reconnect(projectId: string) {
      const other = `https://github.com/acme/other-${randomUUID()}.git`;
      await db().$executeRaw`
        UPDATE repositories SET url = ${other}, url_normalized = ${other.slice(8, -4)}
        WHERE project_id = ${projectId}::uuid`;
      return other;
    }

    it('reuses none of the old answers: the list and the Issue are asked again of the new remote', async () => {
      const { id, remote } = await project();
      await answered(
        id,
        () => list(id),
        { issues: [{ number: 12, title: 'Old', labels: [], updatedAt: '2026-12-01T10:00:00Z' }] },
        'issue_list',
      );
      await answered(id, () => one(id, 12), issueAnswer(id), 'issue');
      expect((await list(id)).body.state).toBe('ready');
      expect((await one(id, 12)).body.state).toBe('ready');
      const other = await reconnect(id);

      const issues = await list(id);
      const issue = await one(id, 12);

      expect(issues.body).toMatchObject({ state: 'loading', issues: [] });
      expect(issue.body).toMatchObject({ state: 'loading', issue: null });
      const claimed = await asWorker('lookups/claim', { workerId: W1 });
      expect(claimed.body).toHaveLength(2);
      for (const lookup of claimed.body) {
        expect(lookup.repository.remoteUrl).toBe(other);
        expect(lookup.repository.remoteUrl).not.toBe(remote);
      }
    });

    it('refuses to start a Run from the old number, starting nothing', async () => {
      const { id } = await project();
      await answered(id, () => one(id, 12), issueAnswer(id), 'issue');
      await reconnect(id);

      const refused = await start(id, { issue: { number: 12 } });

      expectProblem(refused, 422);
      expect(refused.body.errors).toEqual([expect.objectContaining({ path: 'issue' })]);
      expect(await db().run.count()).toBe(0);
    });
  });

  describe('the Runs lists narrowed to one Issue', () => {
    const cancel = (runId: string) =>
      http()
        .post(`/api/runs/${runId}/cancel`)
        .set({ ...operator, Cookie: cookie });
    const runs = (query = '') => http().get(`/api/runs${query}`).set('Cookie', cookie);
    const projectRuns = (projectId: string, query = '') =>
      http().get(`/api/projects/${projectId}/runs${query}`).set('Cookie', cookie);

    /** Starts a Run, from Issue `number` when given, and cancels it to free the Project's slot. */
    async function started(projectId: string, number?: number) {
      // An answer read a moment ago is reused, so only a new number is read.
      if (number !== undefined && (await one(projectId, number)).body.state !== 'ready') {
        await answered(
          projectId,
          () => one(projectId, number),
          issueAnswer(projectId, {
            number,
            url: `https://github.com/acme/${projectId}/issues/${number}`,
          }),
          'issue',
        );
      }
      const response = await start(projectId, number === undefined ? {} : { issue: { number } });
      expect(response.status).toBe(201);
      expect((await cancel(response.body.id as string)).status).toBe(202);
      return response.body.id as string;
    }

    it('gives each row its Issue as a number and a link, or null, and no title', async () => {
      const { id } = await project();
      const plain = await started(id);
      const issued = await started(id, 12);

      for (const answer of [await runs(), await projectRuns(id)]) {
        expect(answer.status).toBe(200);
        const rows = answer.body as { id: string; issue: unknown }[];
        expect(rows.find((row) => row.id === plain)!.issue).toBeNull();
        expect(rows.find((row) => row.id === issued)!.issue).toEqual({
          number: 12,
          url: `https://github.com/acme/${id}/issues/12`,
        });
      }
    });

    it('narrows both lists to the Runs of the number, exact, and combines with the Project', async () => {
      const first = await project();
      const second = await project();
      const twelve = await started(first.id, 12);
      await started(first.id, 120);
      await started(first.id);
      const again = await started(first.id, 12);
      const elsewhere = await started(second.id, 12);

      const all = await runs('?issue=12');
      const inFirst = await projectRuns(first.id, '?issue=12');

      expect((all.body as { id: string }[]).map((row) => row.id).sort()).toEqual(
        [twelve, again, elsewhere].sort(),
      );
      expect((inFirst.body as { id: string }[]).map((row) => row.id)).toEqual([again, twelve]);
      expect((await projectRuns(first.id, '?issue=13')).body).toEqual([]);
      expect((await projectRuns(first.id)).body).toHaveLength(4);
    });

    it.each(['0', '-1', 'abc', '1.5', '2147483648', ''])(
      'refuses the Issue number %j with a 422, on both lists',
      async (value) => {
        const { id } = await project();

        expectProblem(await runs(`?issue=${value}`), 422);
        expectProblem(await projectRuns(id, `?issue=${value}`), 422);
      },
    );
  });
});
