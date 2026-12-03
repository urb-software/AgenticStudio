/** The owner label of the run-time environment file snapshots in the secret store. */
export const RUN_ENVIRONMENT_FILE_SECRET_OWNER = 'executions.run-environment-file';

/**
 * The owner label of the Run's snapshot of its MCP servers' tokens in the secret store: one secret
 * per Run, a JSON object of token by server name.
 */
export const RUN_MCP_TOKENS_SECRET_OWNER = 'executions.run-mcp-tokens';

export const ENVIRONMENT_FILE_SNAPSHOTS = Symbol('ENVIRONMENT_FILE_SNAPSHOTS');

/** Which snapshots of a Run a release deletes. */
export type SnapshotScope = 'all' | 'environment_file' | 'mcp_tokens';

/** The Run's secret snapshots: its Environment file and its MCP servers' tokens. */
export interface EnvironmentFileSnapshots {
  /** Never throws: a failure is logged and retried at the next call. `all` unless said. */
  releaseFor(runId: string, scope?: SnapshotScope): Promise<void>;
}

export const RUN_SNAPSHOT_SETTINGS = Symbol('RUN_SNAPSHOT_SETTINGS');

export interface RunSnapshotSettings {
  retentionDays: number;
}
