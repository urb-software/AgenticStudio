import { describe, expect, it } from 'vitest';
import { McpServer } from '../../../../domain/entities/mcp-server.js';
import { McpServerNotFoundError } from '../../../../domain/errors/mcp-server-errors.js';
import { InMemoryMcpServerRepository } from '../../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { McpServerName } from '../../../../domain/value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../../../domain/value-objects/mcp-server-url.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { ServerTokens } from '../../../server-tokens.js';
import { RemoveServerHandler } from '../handler.js';

const ID = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';

const handlerOver = (
  repository: InMemoryMcpServerRepository,
  secrets = new InMemorySecretStore(),
) => new RemoveServerHandler(repository, new ServerTokens(secrets));

describe('RemoveServerHandler', () => {
  it('removes the server', async () => {
    const repository = new InMemoryMcpServerRepository();
    repository.servers.set(
      ID,
      McpServer.create(
        ID,
        McpServerName.of('docs'),
        McpServerUrl.of('https://a.example.com/mcp'),
        new Date(),
      ),
    );

    await handlerOver(repository).execute({ id: ID });

    expect(repository.servers.size).toBe(0);
  });

  it('is not found for a server that is gone, or an id that is not one', async () => {
    const handler = handlerOver(new InMemoryMcpServerRepository());

    await expect(handler.execute({ id: ID })).rejects.toThrow(McpServerNotFoundError);
    await expect(handler.execute({ id: 'nope' })).rejects.toThrow(McpServerNotFoundError);
  });

  it('deletes the token of the server from the secret store', async () => {
    const repository = new InMemoryMcpServerRepository();
    const secrets = new InMemorySecretStore();
    const ref = await secrets.put('fake-token-1', { owner: 'mcp.server-token' });
    const other = await secrets.put('fake-token-other', { owner: 'mcp.server-token' });
    repository.servers.set(
      ID,
      McpServer.create(
        ID,
        McpServerName.of('docs'),
        McpServerUrl.of('https://a.example.com/mcp'),
        new Date(),
        ref,
      ),
    );

    await handlerOver(repository, secrets).execute({ id: ID });

    expect(secrets.values.has(ref)).toBe(false);
    expect(secrets.values.has(other)).toBe(true);
  });

  it('still removes the server when the secret cannot be deleted', async () => {
    const repository = new InMemoryMcpServerRepository();
    const secrets = new InMemorySecretStore();
    const ref = await secrets.put('fake-token-1', { owner: 'mcp.server-token' });
    repository.servers.set(
      ID,
      McpServer.create(
        ID,
        McpServerName.of('docs'),
        McpServerUrl.of('https://a.example.com/mcp'),
        new Date(),
        ref,
      ),
    );
    secrets.failWith = new Error('unavailable');

    await handlerOver(repository, secrets).execute({ id: ID });

    expect(repository.servers.size).toBe(0);
  });
});
