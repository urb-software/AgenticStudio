import type { McpServerStatusReport } from './mcp-server-status-report.js';
import type { RunMcpServerData } from './run-mcp-server-data.js';

/** The statuses that say the server did not answer; the others say nothing yet. */
const NOT_REACHABLE = new Set(['failed', 'needs_auth', 'disabled']);

/**
 * The MCP servers a Run had when it started, or when it was last followed up: a snapshot of the
 * Project's servers, by name. The last known reachability goes with each; it is never a reason
 * to fail the Run.
 */
export class RunMcpServers {
  private constructor(readonly servers: readonly RunMcpServerData[]) {}

  static none(): RunMcpServers {
    return new RunMcpServers([]);
  }

  static restore(data: readonly RunMcpServerData[]): RunMcpServers {
    return new RunMcpServers(data.map((server) => ({ ...server })));
  }

  /**
   * The servers of a Project as taken now, by name, none of them known to answer yet. A server
   * with a token is noted as having one; the token itself is not kept here.
   */
  static taken(
    servers: readonly { name: string; url: string; token?: string | null }[],
  ): RunMcpServers {
    return new RunMcpServers(
      [...servers]
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map(({ name, url, token }) => ({
          name,
          url,
          reachable: null,
          ...(token === undefined || token === null ? {} : { hasToken: true }),
        })),
    );
  }

  /** Whether any of the servers had a token when the Run took them. */
  get hasTokens(): boolean {
    return this.servers.some((server) => server.hasToken === true);
  }

  /**
   * The same servers with what a step reported: `connected` is reachable, `failed`, `needs_auth`
   * and `disabled` are not, anything else changes nothing. A name the Run does not have is left
   * out, so a report can never add a server.
   */
  withStatuses(reports: readonly McpServerStatusReport[]): RunMcpServers {
    return new RunMcpServers(
      this.servers.map((server) => {
        const report = reports.find((candidate) => candidate.name === server.name);
        if (report === undefined) return server;
        if (report.status === 'connected') return { ...server, reachable: true };
        if (NOT_REACHABLE.has(report.status)) return { ...server, reachable: false };
        return server;
      }),
    );
  }

  /** What the worker's claim carries: name and address only. */
  forClaim(): { name: string; url: string }[] {
    return this.servers.map(({ name, url }) => ({ name, url }));
  }

  toData(): RunMcpServerData[] {
    return this.servers.map((server) => ({ ...server }));
  }
}
