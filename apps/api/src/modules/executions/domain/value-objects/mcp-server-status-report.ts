/** What a step reports of one MCP server: its name and the status the CLI named. */
export interface McpServerStatusReport {
  readonly name: string;
  readonly status: string;
}
