/** One MCP server a Run has, with what is known of whether it answered; `null`: not known yet. */
export interface RunMcpServerData {
  readonly name: string;
  readonly url: string;
  readonly reachable: boolean | null;
}
