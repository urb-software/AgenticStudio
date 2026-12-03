/** One MCP server a Run has, with what is known of whether it answered; `null`: not known yet. */
export interface RunMcpServerData {
  readonly name: string;
  readonly url: string;
  readonly reachable: boolean | null;
  /** Set when the server had a token at the claim; the token itself is never recorded here. */
  readonly hasToken?: boolean;
}
