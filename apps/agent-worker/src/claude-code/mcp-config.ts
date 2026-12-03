import { type McpServerClaim, mcpServerClaimListSchema } from '@agentic-studio/contracts';
import { rm, writeFile } from 'node:fs/promises';
import { AgentFailedError } from '../runner.js';

/** Why a step with a claim of this shape never starts. */
export const MALFORMED_SERVERS =
  "The claim's MCP servers are malformed, so the step did not start. Start the run again.";

/**
 * Writes the step's own MCP file from the claim: remote entries built as data, serialized with
 * `JSON.stringify`, owner-only, created anew. A token goes only here, as an Authorization header.
 * The claim is checked again; a name, address or token the registry would refuse ends the step.
 * Returns the file, or `undefined` (none left) for no servers.
 */
export async function prepareMcpConfig(
  file: string,
  servers: readonly McpServerClaim[],
): Promise<string | undefined> {
  const checked = mcpServerClaimListSchema.safeParse(servers);
  if (!checked.success) throw new AgentFailedError(MALFORMED_SERVERS);
  await removeMcpConfig(file);
  if (checked.data.length === 0) return undefined;
  const entries = new Map(
    checked.data.map(
      ({ name, url, token }) =>
        [
          name,
          token === undefined
            ? { type: 'http', url }
            : { type: 'http', url, headers: { Authorization: `Bearer ${token}` } },
        ] as const,
    ),
  );
  const text = JSON.stringify({ mcpServers: Object.fromEntries(entries) });
  // `wx`: the file is created here, with this mode, never opened over another.
  await writeFile(file, text, { mode: 0o600, flag: 'wx' });
  return file;
}

/** Removes the file after the step; nothing to do when there is none. */
export async function removeMcpConfig(file: string): Promise<void> {
  await rm(file, { force: true });
}
