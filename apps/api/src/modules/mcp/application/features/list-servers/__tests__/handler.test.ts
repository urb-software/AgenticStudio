import { describe, expect, it } from 'vitest';
import { McpServer } from '../../../../domain/entities/mcp-server.js';
import { InMemoryMcpServerRepository } from '../../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { McpServerName } from '../../../../domain/value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../../../domain/value-objects/mcp-server-url.js';
import { ListServersHandler } from '../handler.js';

const NOW = new Date('2026-12-03T10:00:00.000Z');

function server(id: string, name: string): McpServer {
  return McpServer.create(
    id,
    McpServerName.of(name),
    McpServerUrl.of(`https://${name}.example.com/mcp`),
    NOW,
  );
}

describe('ListServersHandler', () => {
  it('lists no server when none is registered', async () => {
    expect(await new ListServersHandler(new InMemoryMcpServerRepository()).execute()).toEqual([]);
  });

  it('lists the servers by name with their address and no check yet', async () => {
    const repository = new InMemoryMcpServerRepository();
    repository.servers.set('b', server('b', 'zeta'));
    repository.servers.set('a', server('a', 'alpha'));

    const listed = await new ListServersHandler(repository).execute();

    expect(listed.map((item) => item.name)).toEqual(['alpha', 'zeta']);
    expect(listed[0]).toEqual({
      id: 'a',
      name: 'alpha',
      url: 'https://alpha.example.com/mcp',
      lastCheck: null,
      createdAt: NOW,
    });
  });
});
