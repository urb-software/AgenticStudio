import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SweepOrphanedServerTokensHandler } from '../../../application/features/sweep-orphaned-server-tokens/handler.js';
import { MCP_SERVER_TOKEN_SECRET_OWNER } from '../../../application/server-tokens.js';
import {
  DATABASE_CLIENT,
  type DatabaseClient,
} from '../../../../../platform/database/database.module.js';
import { SECRET_STORE, type SecretStore } from '../../../../../platform/secrets/index.js';
import {
  signIn,
  startStudioApp,
  startStudioServices,
  STUDIO_ORIGIN,
  type StudioServices,
} from '../../../../../__tests__/studio-test-app.js';

// The leftover server token sweep on the real app and secret store (PostgreSQL and Redis via
// Testcontainers). A zero age stands for "older than an hour" (test setup, no waiting).

describe('Sweep of leftover MCP server tokens (PostgreSQL + Redis via Testcontainers)', () => {
  let services: StudioServices;
  let app: INestApplication;
  let cookie: string;

  const db = () => app.get<DatabaseClient>(DATABASE_CLIENT);
  const store = () => app.get<SecretStore>(SECRET_STORE);
  const sweep = () => app.get(SweepOrphanedServerTokensHandler);
  const exists = (reference: string) =>
    store()
      .get(reference)
      .then(
        () => true,
        () => false,
      );
  const referencedBy = async (name: string) =>
    (
      await db().$queryRaw<{ ref: string }[]>`
        SELECT token_secret_id::text AS ref FROM mcp_servers WHERE name = ${name}`
    )[0]!.ref;

  beforeAll(async () => {
    services = await startStudioServices();
    app = await startStudioApp(services.config);
    cookie = await signIn(app);
  });

  afterAll(async () => {
    await app?.close();
    await services?.stop();
  });

  beforeEach(async () => {
    await db().$executeRaw`TRUNCATE TABLE mcp_servers CASCADE`;
    for (const owner of [MCP_SERVER_TOKEN_SECRET_OWNER, 'tests.other-kind']) {
      for (const ref of await store().listOlderThan(owner, 0)) await store().delete(ref);
    }
  });

  it('deletes an old token no server refers to and keeps the rest', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/mcp/servers')
      .set({ Origin: STUDIO_ORIGIN, Cookie: cookie })
      .send({ name: 'docs', url: 'https://mcp.example.com/mcp', token: 'fake-token-1' });
    expect(created.status).toBe(201);
    const referenced = await referencedBy('docs');
    const orphan = await store().put('left over', { owner: MCP_SERVER_TOKEN_SECRET_OWNER });
    const other = await store().put('other kind', { owner: 'tests.other-kind' });

    const { deleted } = await sweep().execute({ olderThanMs: 0 });

    expect(deleted).toBe(1);
    expect(await exists(orphan)).toBe(false);
    expect(await exists(referenced)).toBe(true);
    expect(await exists(other)).toBe(true);
  });

  it('keeps a token younger than an hour even when nothing refers to it', async () => {
    const young = await store().put('left over', { owner: MCP_SERVER_TOKEN_SECRET_OWNER });

    await expect(sweep().execute()).resolves.toEqual({ deleted: 0 });

    expect(await exists(young)).toBe(true);
  });
});
