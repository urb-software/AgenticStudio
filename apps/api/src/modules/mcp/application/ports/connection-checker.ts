export const MCP_CONNECTION_CHECKER = Symbol('MCP_CONNECTION_CHECKER');

/** What a check found: the tools the server listed, or Studio's own short reason it failed. */
export type ConnectionOutcome =
  { ok: true; tools: { name: string; description: string }[] } | { ok: false; reason: string };

/** Contacts a server from Studio; its adapter is the only code that connects to one. */
export interface McpConnectionChecker {
  /**
   * Never throws for a server that does not answer; that is a failed outcome. A `token` is sent
   * as a bearer token and never appears in the outcome.
   */
  check(url: string, token?: string): Promise<ConnectionOutcome>;
}
