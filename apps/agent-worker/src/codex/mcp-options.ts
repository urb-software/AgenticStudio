import { mcpServerClaimListSchema, type McpServerClaim } from '@agentic-studio/contracts';
import { MALFORMED_SERVERS } from '../claude-code/mcp-config.js';
import { AgentFailedError } from '../runner.js';

/**
 * The per-step `-c` options that give a Codex step the Project's MCP servers (compliance record,
 * amendment 2026-12-03). They are command-line options of one step, never written into the Codex
 * home's `config.toml`, so another Run's step never sees them.
 */

const ESCAPES: Record<string, string> = {
  '\\': '\\\\',
  '"': '\\"',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\f': '\\f',
  '\r': '\\r',
};

/** A value as a TOML basic string: the backslash, the quote and every control character escaped. */
export function tomlBasicString(value: string): string {
  // eslint-disable-next-line no-control-regex
  const escaped = value.replace(/[\\"\u0000-\u001f\u007f]/g, (char) => {
    return ESCAPES[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
  return `"${escaped}"`;
}

/**
 * The options for the claim's servers, the claim checked again: a name or address the registry
 * would refuse ends the step. Every option is its own argument; a name is safe as a bare key.
 */
export function codexMcpArguments(servers: readonly McpServerClaim[]): string[] {
  const checked = mcpServerClaimListSchema.safeParse(servers);
  if (!checked.success) throw new AgentFailedError(MALFORMED_SERVERS);
  return checked.data.flatMap(({ name, url }) => [
    '-c',
    `mcp_servers.${name}.url=${tomlBasicString(url)}`,
    '-c',
    `mcp_servers.${name}.default_tools_approval_mode=${tomlBasicString('approve')}`,
  ]);
}
