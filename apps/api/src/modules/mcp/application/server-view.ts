import type { McpServer } from '../domain/entities/mcp-server.js';
import type { ConnectionCheck } from '../domain/value-objects/connection-check.js';

/** What one connection check found, as the queries and commands that show it report it. */
export interface ConnectionCheckView {
  at: Date;
  ok: boolean;
  /** Studio's own short text; `null` when the check succeeded. */
  reason: string | null;
  tools: { name: string; description: string }[];
}

/** A registered server as the queries and commands that show one report it. */
export interface ServerView {
  id: string;
  name: string;
  url: string;
  /** `null` when the server was never checked, or its address changed since. */
  lastCheck: ConnectionCheckView | null;
  /** Whether a token is kept for the server; the token itself is never in a view. */
  hasToken: boolean;
  createdAt: Date;
}

export function connectionCheckView(check: ConnectionCheck): ConnectionCheckView {
  return {
    at: new Date(check.at),
    ok: check.ok,
    reason: check.reason,
    tools: check.tools.map((tool) => ({ name: tool.name, description: tool.description })),
  };
}

export function serverView(server: McpServer): ServerView {
  return {
    id: server.id,
    name: server.name.value,
    url: server.url.value,
    lastCheck: server.lastCheck ? connectionCheckView(server.lastCheck) : null,
    hasToken: server.hasToken,
    createdAt: new Date(server.createdAt),
  };
}
