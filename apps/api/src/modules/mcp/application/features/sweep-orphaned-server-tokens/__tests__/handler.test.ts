import { describe, expect, it } from 'vitest';
import { InMemoryMcpServerRepository } from '../../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { DOCS_ID, registryWith } from '../../../../domain/repositories/__tests__/mcp-fixtures.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { MCP_SERVER_TOKEN_SECRET_OWNER } from '../../../server-tokens.js';
import { MCP_SERVER_TOKEN_ORPHAN_AGE_MS, SweepOrphanedServerTokensHandler } from '../handler.js';

const HOUR = MCP_SERVER_TOKEN_ORPHAN_AGE_MS;

function setUp(registry: InMemoryMcpServerRepository = new InMemoryMcpServerRepository()) {
  const secrets = new InMemorySecretStore();
  const handler = new SweepOrphanedServerTokensHandler(registry, secrets);
  const keep = (owner = MCP_SERVER_TOKEN_SECRET_OWNER) => secrets.put('t', { owner });
  return { secrets, handler, keep };
}

describe('SweepOrphanedServerTokensHandler', () => {
  it('deletes an unreferenced token an hour old and says how many', async () => {
    const { secrets, handler, keep } = setUp();
    const ref = await keep();
    secrets.now = HOUR;

    await expect(handler.execute()).resolves.toEqual({ deleted: 1 });

    expect(secrets.values.has(ref)).toBe(false);
  });

  it('keeps an unreferenced token younger than an hour', async () => {
    const { secrets, handler, keep } = setUp();
    const ref = await keep();
    secrets.now = HOUR - 1;

    await expect(handler.execute()).resolves.toEqual({ deleted: 0 });

    expect(secrets.values.has(ref)).toBe(true);
  });

  it('keeps an old token a server refers to', async () => {
    const secrets = new InMemorySecretStore();
    const ref = await secrets.put('t', { owner: MCP_SERVER_TOKEN_SECRET_OWNER });
    const { registry } = registryWith([DOCS_ID, 'docs', 'https://a.example.com/mcp', ref]);
    secrets.now = 5 * HOUR;

    await expect(
      new SweepOrphanedServerTokensHandler(registry, secrets).execute(),
    ).resolves.toEqual({ deleted: 0 });

    expect(secrets.values.has(ref)).toBe(true);
  });

  it('never touches a secret of another owner', async () => {
    const { secrets, handler, keep } = setUp();
    const ref = await keep('executions.run-mcp-tokens');
    secrets.now = 5 * HOUR;

    await expect(handler.execute()).resolves.toEqual({ deleted: 0 });

    expect(secrets.values.has(ref)).toBe(true);
  });

  it('deletes only the unreferenced of a mixed set, at most one batch a pass', async () => {
    const secrets = new InMemorySecretStore();
    const referenced = await secrets.put('t', { owner: MCP_SERVER_TOKEN_SECRET_OWNER });
    const { registry } = registryWith([DOCS_ID, 'docs', 'https://a.example.com/mcp', referenced]);
    const handler = new SweepOrphanedServerTokensHandler(registry, secrets);
    const orphans: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      orphans.push(await secrets.put('t', { owner: MCP_SERVER_TOKEN_SECRET_OWNER }));
    }
    secrets.now = 2 * HOUR;

    await expect(handler.execute({ batchSize: 2 })).resolves.toEqual({ deleted: 2 });
    await expect(handler.execute({ batchSize: 2 })).resolves.toEqual({ deleted: 1 });

    expect(orphans.some((ref) => secrets.values.has(ref))).toBe(false);
    expect(secrets.values.has(referenced)).toBe(true);
  });

  it('reports what it deleted when the store fails part way, and does not throw', async () => {
    const secrets = new InMemorySecretStore();
    const handler = new SweepOrphanedServerTokensHandler(
      new InMemoryMcpServerRepository(),
      secrets,
    );
    const refs: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      refs.push(await secrets.put('t', { owner: MCP_SERVER_TOKEN_SECRET_OWNER }));
    }
    secrets.now = 2 * HOUR;
    const lines: string[] = [];
    const logger = (handler as unknown as { logger: Record<string, unknown> }).logger;
    logger.log = (message: string) => lines.push(message);
    logger.warn = (message: string) => lines.push(message);
    const succeed = 2;
    const realDelete = secrets.delete.bind(secrets);
    let calls = 0;
    secrets.delete = (reference: string) =>
      (calls += 1) > succeed ? Promise.reject(new Error('db down')) : realDelete(reference);

    await expect(handler.execute()).resolves.toEqual({ deleted: succeed });

    const gone = refs.filter((ref) => !secrets.values.has(ref));
    expect(gone).toEqual(refs.slice(0, succeed));
    expect(lines).toHaveLength(1);
  });

  it('never throws: an unavailable store is a pass that deleted nothing', async () => {
    const { secrets, handler } = setUp();
    secrets.failWith = new Error('db down with secret-value');

    await expect(handler.execute()).resolves.toEqual({ deleted: 0 });
  });
});
