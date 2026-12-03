import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DATABASE_CLIENT, type DatabaseClient } from '../platform/database/database.module.js';
import { SECRET_STORE, type SecretStore } from '../platform/secrets/index.js';
import { problemDetailsSchema } from '../platform/http/problem-details.js';
import { refusedPorts, type RefusedPorts } from './refused-port.js';
import {
  signIn,
  startStudioApp,
  startStudioServices,
  STUDIO_ORIGIN,
  type StudioServices,
} from './studio-test-app.js';

// The MCP registry over HTTP on the real app (PostgreSQL and Redis via Testcontainers). The
// answers of a real server are covered by the checker's own tests; here a server that cannot
// answer shows the failed check end to end.

const NOT_FOUND = 'urn:agentic-studio:problem:mcp-server-not-found';
const LIMIT = 'urn:agentic-studio:problem:mcp-server-limit';
const UNKNOWN = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const PROJECT_NOT_FOUND = 'urn:agentic-studio:problem:mcp-project-not-found';
const SERVERS_UNKNOWN = 'urn:agentic-studio:problem:mcp-servers-unknown';

describe('MCP registry API (PostgreSQL + Redis via Testcontainers)', () => {
  let services: StudioServices;
  let app: INestApplication;
  let cookie: string;
  let ports: RefusedPorts;

  const db = () => app.get<DatabaseClient>(DATABASE_CLIENT);
  const http = () => request(app.getHttpServer());
  const asOperator = (call: request.Test) => call.set({ Origin: STUDIO_ORIGIN, Cookie: cookie });
  const add = (name: string, url = 'https://mcp.example.com/mcp') =>
    asOperator(http().post('/api/mcp/servers')).send({ name, url });
  const list = () => http().get('/api/mcp/servers').set('Cookie', cookie);

  beforeAll(async () => {
    services = await startStudioServices();
    ports = refusedPorts();
    app = await startStudioApp(services.config);
    cookie = await signIn(app);
  });

  afterAll(async () => {
    await app?.close();
    await ports?.release();
    await services?.stop();
  });

  beforeEach(async () => {
    await db().$executeRaw`TRUNCATE TABLE mcp_servers CASCADE`;
  });

  describe('who may call it', () => {
    it.each([
      ['get', '/api/mcp/servers'],
      ['post', '/api/mcp/servers'],
      ['patch', `/api/mcp/servers/${UNKNOWN}`],
      ['delete', `/api/mcp/servers/${UNKNOWN}`],
      ['post', `/api/mcp/servers/${UNKNOWN}/check`],
    ] as const)('answers %s %s with 401 without the operator session', async (method, path) => {
      const response = await http()[method](path).set('Origin', STUDIO_ORIGIN).send({});

      expect(response.status).toBe(401);
    });
  });

  describe('registering and listing', () => {
    it('lists nothing at first', async () => {
      const response = await list();

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [] });
    });

    it('registers a server, answers it without a check, and lists it by name', async () => {
      const created = await add('zeta', 'https://mcp.example.com');
      expect(created.status).toBe(201);
      expect(created.body).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: 'zeta',
        url: 'https://mcp.example.com/',
        lastCheck: null,
        hasToken: false,
      });
      expect((await add('alpha')).status).toBe(201);

      const listed = await list();

      expect(listed.body.items.map((item: { name: string }) => item.name)).toEqual([
        'alpha',
        'zeta',
      ]);
    });

    it.each([
      ['a name with an underscore', { name: 'my_server', url: 'https://a.example.com' }, 'name'],
      ['a name with a capital', { name: 'Docs', url: 'https://a.example.com' }, 'name'],
      ['a name that is too long', { name: 'a'.repeat(33), url: 'https://a.example.com' }, 'name'],
      ['an address that is not https', { name: 'docs', url: 'http://a.example.com' }, 'url'],
      ['an address with a password', { name: 'docs', url: 'https://u:p@a.example.com' }, 'url'],
      ['an address with a fragment', { name: 'docs', url: 'https://a.example.com/#x' }, 'url'],
      ['an address that is not one', { name: 'docs', url: 'not-an-address' }, 'url'],
      ['an empty address', { name: 'docs', url: '' }, 'url'],
      [
        'an address that is too long',
        { name: 'docs', url: `https://a.example.com/${'a'.repeat(2100)}` },
        'url',
      ],
    ])('refuses %s with a reason next to the field', async (_label, body, path) => {
      const response = await asOperator(http().post('/api/mcp/servers')).send(body);

      expect(response.status).toBe(400);
      const problem = problemDetailsSchema.parse(response.body);
      expect(problem.errors?.map((error) => error.path)).toContain(path);
      expect(problem.errors?.[0]?.message).not.toBe('');
      expect((await list()).body.items).toEqual([]);
    });

    it('refuses a field it does not know', async () => {
      const response = await asOperator(http().post('/api/mcp/servers')).send({
        name: 'docs',
        url: 'https://a.example.com',
        headers: { Authorization: 'x' },
      });

      expect(response.status).toBe(400);
    });

    it('refuses a name that is taken, with a 409 on the name', async () => {
      await add('docs');

      const response = await add('docs', 'https://b.example.com');

      expect(response.status).toBe(409);
      expect(problemDetailsSchema.parse(response.body).errors?.[0]?.path).toBe('name');
    });

    it('keeps one of two servers added with the same name at once, and refuses the other', async () => {
      const results = await Promise.all([add('twin'), add('twin', 'https://b.example.com')]);

      expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
      expect((await list()).body.items).toHaveLength(1);
    });

    it('refuses the 51st server with a 409 of its own type, and keeps 50 under a race', async () => {
      const results = await Promise.all(
        Array.from({ length: 60 }, (_, index) => add(`server-${index}`)),
      );

      const created = results.filter((result) => result.status === 201);
      const refused = results.filter((result) => result.status === 409);
      expect(created).toHaveLength(50);
      expect(refused).toHaveLength(10);
      expect(refused[0]?.body.type).toBe(LIMIT);
      expect((await list()).body.items).toHaveLength(50);
    });
  });

  describe('editing and removing', () => {
    it('renames a server and changes its address', async () => {
      const { id } = (await add('docs')).body;

      const response = await asOperator(http().patch(`/api/mcp/servers/${id}`)).send({
        name: 'manuals',
        url: 'https://other.example.com/mcp',
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id,
        name: 'manuals',
        url: 'https://other.example.com/mcp',
      });
    });

    it('refuses an edit that changes nothing, a taken name and a bad address', async () => {
      await add('wiki');
      const { id } = (await add('docs')).body;
      const patch = (body: object) => asOperator(http().patch(`/api/mcp/servers/${id}`)).send(body);

      expect((await patch({})).status).toBe(400);
      expect((await patch({ name: 'wiki' })).status).toBe(409);
      expect((await patch({ url: 'http://a.example.com' })).status).toBe(400);
      expect((await patch({ name: 'A_B' })).status).toBe(400);
    });

    it('answers 404 for an unknown server and for an id that is not a UUID', async () => {
      for (const id of [UNKNOWN, 'not-an-id']) {
        for (const call of [
          asOperator(http().patch(`/api/mcp/servers/${id}`)).send({ name: 'x' }),
          asOperator(http().delete(`/api/mcp/servers/${id}`)),
          asOperator(http().post(`/api/mcp/servers/${id}/check`)),
        ]) {
          const response = await call;
          expect(response.status).toBe(404);
          expect(response.body.type).toBe(NOT_FOUND);
        }
      }
    });

    it('removes a server for good', async () => {
      const { id } = (await add('docs')).body;

      const removed = await asOperator(http().delete(`/api/mcp/servers/${id}`));

      expect(removed.status).toBe(204);
      expect((await list()).body.items).toEqual([]);
      expect((await asOperator(http().delete(`/api/mcp/servers/${id}`))).status).toBe(404);
    });
  });

  describe('the connection check', () => {
    it('shows why a server that cannot answer failed, keeps it, and clears it with a new address', async () => {
      const port = await ports.reserve();
      const { id } = (await add('docs', `https://127.0.0.1:${port}/mcp`)).body;

      const checked = await asOperator(http().post(`/api/mcp/servers/${id}/check`));

      expect(checked.status).toBe(200);
      expect(checked.body).toEqual({
        at: expect.any(String),
        ok: false,
        reason: expect.stringMatching(/connection/i),
        tools: [],
      });
      expect(checked.body.reason).not.toContain('127.0.0.1');
      expect((await list()).body.items[0].lastCheck).toEqual(checked.body);

      const edited = await asOperator(http().patch(`/api/mcp/servers/${id}`)).send({
        url: 'https://other.example.com/mcp',
      });

      expect(edited.body.lastCheck).toBeNull();
    });

    it('keeps the last check when only the name changes', async () => {
      const port = await ports.reserve();
      const { id } = (await add('docs', `https://127.0.0.1:${port}/mcp`)).body;
      await asOperator(http().post(`/api/mcp/servers/${id}/check`));

      const renamed = await asOperator(http().patch(`/api/mcp/servers/${id}`)).send({
        name: 'manuals',
      });

      expect(renamed.body.lastCheck).toMatchObject({ ok: false });
    });
  });
  describe('switching servers on for a project', () => {
    let projectId: string;
    let otherProjectId: string;
    const serversOf = (id: string) =>
      http().get(`/api/projects/${id}/mcp-servers`).set('Cookie', cookie);
    const setServers = (id: string, serverIds: unknown) =>
      asOperator(http().put(`/api/projects/${id}/mcp-servers`)).send({ serverIds });
    const createProject = async (name: string) =>
      (await asOperator(http().post('/api/projects')).send({ name })).body.id as string;

    beforeEach(async () => {
      await db().$executeRaw`TRUNCATE TABLE projects CASCADE`;
      projectId = await createProject('Shop');
      otherProjectId = await createProject('Blog');
    });

    it.each([
      ['get', '/api/projects/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d/mcp-servers'],
      ['put', '/api/projects/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d/mcp-servers'],
    ] as const)('answers %s %s with 401 without the operator session', async (method, path) => {
      const response = await http()[method](path).set('Origin', STUDIO_ORIGIN).send({});

      expect(response.status).toBe(401);
    });

    it('has no server switched on at first, and finds no unknown project', async () => {
      expect((await serversOf(projectId)).body).toEqual({ serverIds: [] });

      const missing = await serversOf(UNKNOWN);
      expect(missing.status).toBe(404);
      expect(problemDetailsSchema.parse(missing.body).type).toBe(PROJECT_NOT_FOUND);
      expect((await serversOf('not-an-id')).status).toBe(404);
      expect((await setServers(UNKNOWN, [])).status).toBe(404);
    });

    it('replaces the set, for this project only', async () => {
      const docs = (await add('docs')).body.id as string;
      const wiki = (await add('wiki', 'https://wiki.example.com/mcp')).body.id as string;

      const first = await setServers(projectId, [docs, wiki]);
      expect(first.status).toBe(200);
      expect([...first.body.serverIds].sort()).toEqual([docs, wiki].sort());
      await setServers(otherProjectId, [wiki]);

      const second = await setServers(projectId, [wiki]);

      expect(second.body).toEqual({ serverIds: [wiki] });
      expect((await serversOf(projectId)).body).toEqual({ serverIds: [wiki] });
      expect((await serversOf(otherProjectId)).body).toEqual({ serverIds: [wiki] });
      expect((await setServers(projectId, [])).body).toEqual({ serverIds: [] });
      expect((await serversOf(otherProjectId)).body).toEqual({ serverIds: [wiki] });
    });

    it('refuses a server that is not registered with a 422, and changes nothing', async () => {
      const docs = (await add('docs')).body.id as string;
      await setServers(projectId, [docs]);

      const response = await setServers(projectId, [UNKNOWN]);

      expect(response.status).toBe(422);
      expect(problemDetailsSchema.parse(response.body).type).toBe(SERVERS_UNKNOWN);
      expect((await setServers(projectId, ['not-an-id'])).status).toBe(422);
      expect((await serversOf(projectId)).body).toEqual({ serverIds: [docs] });
    });

    it('refuses a body that is not a list of at most the limit', async () => {
      expect((await setServers(projectId, 'docs')).status).toBe(400);
      expect(
        (
          await setServers(
            projectId,
            Array.from({ length: 51 }, () => UNKNOWN),
          )
        ).status,
      ).toBe(400);
      const withExtra = await asOperator(http().put(`/api/projects/${projectId}/mcp-servers`)).send(
        {
          serverIds: [],
          token: 'x',
        },
      );
      expect(withExtra.status).toBe(400);
    });

    it('switches a server off for every project when it is removed from the registry', async () => {
      const docs = (await add('docs')).body.id as string;
      await setServers(projectId, [docs]);
      await setServers(otherProjectId, [docs]);

      const removed = await asOperator(http().delete(`/api/mcp/servers/${docs}`));

      expect(removed.status).toBe(204);
      expect((await serversOf(projectId)).body).toEqual({ serverIds: [] });
      expect((await serversOf(otherProjectId)).body).toEqual({ serverIds: [] });
    });

    it('removes the binding with the project', async () => {
      const docs = (await add('docs')).body.id as string;
      await setServers(projectId, [docs]);

      await db().$executeRaw`DELETE FROM projects WHERE id = ${projectId}::uuid`;

      expect(await db().projectMcpServer.count()).toBe(0);
    });
  });

  describe('the token', () => {
    const TOKEN = 'fake-token-1';
    const secretRef = async (id: string) =>
      (
        await db().$queryRaw<{ ref: string | null }[]>`
          SELECT token_secret_id::text AS ref FROM mcp_servers WHERE id = ${id}::uuid`
      )[0]?.ref ?? null;
    /** 1 while the secret store still holds the secret, 0 once it is gone. */
    const secretRows = (reference: string) =>
      app
        .get<SecretStore>(SECRET_STORE)
        .get(reference)
        .then(
          () => 1,
          () => 0,
        );
    const addWithToken = (name: string, token: string | undefined) =>
      asOperator(http().post('/api/mcp/servers')).send({
        name,
        url: 'https://mcp.example.com/mcp',
        ...(token === undefined ? {} : { token }),
      });
    const patch = (id: string, body: object) =>
      asOperator(http().patch(`/api/mcp/servers/${id}`)).send(body);

    it('is kept in the secret store, and no answer shows it again, only that there is one', async () => {
      const created = await addWithToken('docs', TOKEN);

      expect(created.status).toBe(201);
      expect(created.body.hasToken).toBe(true);
      expect(JSON.stringify(created.body)).not.toContain(TOKEN);
      const ref = await secretRef(created.body.id);
      expect(ref).toMatch(/^[0-9a-f-]{36}$/);
      expect(await secretRows(ref!)).toBe(1);
      const listed = await list();
      expect(listed.body.items[0].hasToken).toBe(true);
      expect(JSON.stringify(listed.body)).not.toContain(TOKEN);
    });

    it('is replaced and removed with PATCH, deleting the earlier secret each time', async () => {
      const created = await addWithToken('docs', TOKEN);
      const first = (await secretRef(created.body.id))!;

      const replaced = await patch(created.body.id, { token: 'fake-token-2' });
      const second = (await secretRef(created.body.id))!;

      expect(replaced.status).toBe(200);
      expect(replaced.body.hasToken).toBe(true);
      expect(second).not.toBe(first);
      expect(await secretRows(first)).toBe(0);
      expect(await secretRows(second)).toBe(1);

      const kept = await patch(created.body.id, { name: 'manuals' });
      expect(kept.body.hasToken).toBe(true);
      expect(await secretRef(created.body.id)).toBe(second);

      const removed = await patch(created.body.id, { token: null });
      expect(removed.status).toBe(200);
      expect(removed.body.hasToken).toBe(false);
      expect(await secretRef(created.body.id)).toBeNull();
      expect(await secretRows(second)).toBe(0);
    });

    it('is deleted from the secret store with the server', async () => {
      const created = await addWithToken('docs', TOKEN);
      const ref = (await secretRef(created.body.id))!;

      const removed = await asOperator(http().delete(`/api/mcp/servers/${created.body.id}`));

      expect(removed.status).toBe(204);
      expect(await secretRows(ref)).toBe(0);
    });

    it.each([
      ['with a space', 'two words'],
      ['with a placeholder', 'abc${HOME}'],
      ['empty', ''],
      ['with a non-ASCII character', 'caf\u00e9'],
      ['too long', 'a'.repeat(4097)],
    ])('refuses a token %s next to the field, without repeating it', async (_label, token) => {
      const response = await addWithToken('docs', token);

      expect(response.status).toBe(400);
      const problem = problemDetailsSchema.parse(response.body);
      expect(problem.errors?.map((error) => error.path)).toContain('token');
      if (token.length > 3) expect(JSON.stringify(response.body)).not.toContain(token.slice(0, 20));
      expect((await list()).body.items).toEqual([]);
    });

    it('refuses an edit with a token of another form and keeps the token it has', async () => {
      const created = await addWithToken('docs', TOKEN);
      const ref = (await secretRef(created.body.id))!;

      const response = await patch(created.body.id, { token: 'two words' });

      expect(response.status).toBe(400);
      expect(await secretRef(created.body.id)).toBe(ref);
    });

    it('refuses an edit that changes nothing, and a token that is not a string', async () => {
      const created = await addWithToken('docs', TOKEN);

      expect((await patch(created.body.id, {})).status).toBe(400);
      expect((await patch(created.body.id, { token: 7 })).status).toBe(400);
    });

    it('shows a failed check without the token, and keeps none of it in the last check', async () => {
      const port = await ports.reserve();
      const created = await asOperator(http().post('/api/mcp/servers')).send({
        name: 'down',
        url: `https://127.0.0.1:${port}/mcp`,
        token: TOKEN,
      });

      const checked = await asOperator(http().post(`/api/mcp/servers/${created.body.id}/check`));

      expect(checked.status).toBe(200);
      expect(checked.body.ok).toBe(false);
      expect(JSON.stringify(checked.body)).not.toContain(TOKEN);
      expect(JSON.stringify((await list()).body)).not.toContain(TOKEN);
    });
  });
});
