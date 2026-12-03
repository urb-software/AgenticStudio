-- The token of an MCP server (`mcp` module) and the tokens of a Run's MCP servers (`executions`
-- module): only secret store references, never a value. Additive.
-- Rollback: ALTER TABLE "runs" DROP COLUMN "mcp_tokens_secret_id";
--           ALTER TABLE "mcp_servers" DROP COLUMN "token_secret_id";

-- The secret store's reference to the server's token; null for a server without one.
ALTER TABLE "mcp_servers" ADD COLUMN "token_secret_id" UUID;

-- The reference to the Run's snapshot of its servers' tokens (one secret, a JSON object by server
-- name), kept for log redaction and for a resume until the Run's other snapshots are released.
ALTER TABLE "runs" ADD COLUMN "mcp_tokens_secret_id" UUID;
