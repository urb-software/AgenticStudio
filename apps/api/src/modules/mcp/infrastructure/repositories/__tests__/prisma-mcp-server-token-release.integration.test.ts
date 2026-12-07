import { randomUUID } from 'node:crypto';
import { createDatabaseClient, type DatabaseClient } from '@agentic-studio/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  startStudioServices,
  type StudioServices,
} from '../../../../../__tests__/studio-test-app.js';
import { McpServer } from '../../../domain/entities/mcp-server.js';
import { McpServerLimit } from '../../../domain/value-objects/mcp-server-limit.js';
import { McpServerName } from '../../../domain/value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../../domain/value-objects/mcp-server-url.js';
import { PrismaMcpServerRepository } from '../prisma-mcp-server-repository.js';

// The conditional delete on PostgreSQL (Testcontainers), including a save during the sweep.

describe('PrismaMcpServerRepository.releaseUnreferencedTokens (PostgreSQL via Testcontainers)', () => {
  let services: StudioServices;
  let db: DatabaseClient;
  let writer: DatabaseClient;
  let repository: PrismaMcpServerRepository;
  let writerRepository: PrismaMcpServerRepository;

  beforeAll(async () => {
    services = await startStudioServices();
    db = createDatabaseClient(services.config.databaseUrl);
    writer = createDatabaseClient(services.config.databaseUrl);
    repository = new PrismaMcpServerRepository(db);
    writerRepository = new PrismaMcpServerRepository(writer);
  });

  afterAll(async () => {
    await db?.$disconnect();
    await writer?.$disconnect();
    await services?.stop();
  });

  const server = (name: string, tokenRef: string | null) =>
    McpServer.create(
      randomUUID(),
      McpServerName.of(name),
      McpServerUrl.of(`https://${name}.example.com/mcp`),
      new Date(),
      tokenRef,
    );
  const limit = McpServerLimit.standard();

  it('deletes only the unreferenced of the candidates, up to the limit', async () => {
    const kept = randomUUID();
    const leftovers = [randomUUID(), randomUUID(), randomUUID()];
    await repository.add(server('referenced', kept), limit);
    const released: string[] = [];

    const deleted = await repository.releaseUnreferencedTokens(
      [kept, ...leftovers],
      (ref) => {
        released.push(ref);
        return Promise.resolve();
      },
      2,
    );

    expect(deleted).toBe(2);
    expect(released).toEqual(leftovers.slice(0, 2));
  });

  it('makes a save during the sweep wait until the sweep has finished', async () => {
    const leftover = randomUUID();
    const events: string[] = [];
    let saved: Promise<void> | undefined;

    await repository.releaseUnreferencedTokens(
      [leftover],
      async () => {
        saved = writerRepository.add(server('waiting', null), limit).then(() => {
          events.push('saved');
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        events.push('released');
      },
      10,
    );
    await saved;

    expect(events).toEqual(['released', 'saved']);
  });

  it('keeps the secret of a server committed after its selection and before the lock', async () => {
    const early = randomUUID();
    await writerRepository.add(server('early', early), limit);
    const released: string[] = [];

    await repository.releaseUnreferencedTokens(
      [early],
      (ref) => {
        released.push(ref);
        return Promise.resolve();
      },
      10,
    );

    expect(released).toEqual([]);
  });
});
