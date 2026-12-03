import { describe, expect, it } from 'vitest';
import { McpServer } from '../../../../domain/entities/mcp-server.js';
import { McpServerNotFoundError } from '../../../../domain/errors/mcp-server-errors.js';
import { InMemoryMcpServerRepository } from '../../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { McpServerName } from '../../../../domain/value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../../../domain/value-objects/mcp-server-url.js';
import { RemoveServerHandler } from '../handler.js';

const ID = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';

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

    await new RemoveServerHandler(repository).execute({ id: ID });

    expect(repository.servers.size).toBe(0);
  });

  it('is not found for a server that is gone, or an id that is not one', async () => {
    const handler = new RemoveServerHandler(new InMemoryMcpServerRepository());

    await expect(handler.execute({ id: ID })).rejects.toThrow(McpServerNotFoundError);
    await expect(handler.execute({ id: 'nope' })).rejects.toThrow(McpServerNotFoundError);
  });
});
