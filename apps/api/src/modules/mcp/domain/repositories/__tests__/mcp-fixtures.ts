import { McpServer } from '../../entities/mcp-server.js';
import { McpServerName } from '../../value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../value-objects/mcp-server-url.js';
import { InMemoryMcpServerRepository } from './in-memory-mcp-server-repository.js';
import { InMemoryProjectMcpServersRepository } from './in-memory-project-mcp-servers-repository.js';

export const PROJECT_ID = '7d3e1a2b-5c4f-4a8b-9e0d-1f2a3b4c5d6e';
export const OTHER_PROJECT_ID = '8e4f2b3c-6d50-4b9c-8f1e-2a3b4c5d6e7f';
export const DOCS_ID = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
export const WIKI_ID = '4a3c9d2f-5e6b-4c7d-8e8f-9a0b1c2d3e4f';

export function registryWith(
  ...servers: [id: string, name: string, url: string, tokenRef?: string][]
) {
  const registry = new InMemoryMcpServerRepository();
  for (const [id, name, url, tokenRef] of servers) {
    registry.servers.set(
      id,
      McpServer.create(
        id,
        McpServerName.of(name),
        McpServerUrl.of(url),
        new Date(),
        tokenRef ?? null,
      ),
    );
  }
  return { registry, bindings: new InMemoryProjectMcpServersRepository(registry) };
}

export const standardRegistry = () =>
  registryWith(
    [DOCS_ID, 'docs', 'https://docs.example.com/mcp'],
    [WIKI_ID, 'wiki', 'https://wiki.example.com/mcp'],
  );
