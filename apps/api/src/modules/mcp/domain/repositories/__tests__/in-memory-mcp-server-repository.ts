import { McpServer } from '../../entities/mcp-server.js';
import {
  McpServerLimitReachedError,
  McpServerNameTakenError,
} from '../../errors/mcp-server-errors.js';
import type { McpServerLimit } from '../../value-objects/mcp-server-limit.js';
import type { McpServerRepository } from '../mcp-server-repository.js';

export class InMemoryMcpServerRepository implements McpServerRepository {
  readonly servers = new Map<string, McpServer>();

  add(server: McpServer, limit: McpServerLimit): Promise<void> {
    if (!limit.allowsAnother(this.servers.size)) {
      return Promise.reject(new McpServerLimitReachedError(limit.max));
    }
    if (this.nameTaken(server.name.value, server.id)) {
      return Promise.reject(new McpServerNameTakenError());
    }
    this.servers.set(server.id, server);
    return Promise.resolve();
  }

  find(id: string): Promise<McpServer | null> {
    return Promise.resolve(this.servers.get(id) ?? null);
  }

  findAll(): Promise<McpServer[]> {
    return Promise.resolve(
      [...this.servers.values()].sort((a, b) => a.name.value.localeCompare(b.name.value)),
    );
  }

  update(id: string, change: (server: McpServer) => McpServer): Promise<McpServer | null> {
    const current = this.servers.get(id);
    if (!current) return Promise.resolve(null);
    const changed = change(current);
    if (this.nameTaken(changed.name.value, id)) {
      return Promise.reject(new McpServerNameTakenError());
    }
    this.servers.set(id, changed);
    return Promise.resolve(changed);
  }

  remove(id: string): Promise<McpServer | null> {
    const current = this.servers.get(id) ?? null;
    this.servers.delete(id);
    return Promise.resolve(current);
  }

  referencedTokens(candidates: string[]): Promise<string[]> {
    const referenced = new Set([...this.servers.values()].map((server) => server.tokenRef));
    return Promise.resolve(candidates.filter((reference) => referenced.has(reference)));
  }

  private nameTaken(name: string, exceptId: string): boolean {
    return [...this.servers.values()].some(
      (server) => server.id !== exceptId && server.name.value === name,
    );
  }
}
