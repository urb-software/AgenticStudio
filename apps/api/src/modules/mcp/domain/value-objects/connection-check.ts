import { McpTool, type McpToolData } from './mcp-tool.js';

export interface ConnectionCheckData {
  at: Date;
  ok: boolean;
  reason: string | null;
  tools: McpToolData[];
}

/**
 * What one connection check found: the tools a server listed, or Studio's own short reason why
 * it could not. A server's answer reaches the store only through the bounds here.
 */
export class ConnectionCheck {
  static readonly MAX_TOOLS = 200;
  static readonly MAX_REASON_LENGTH = 200;

  private constructor(
    readonly at: Date,
    readonly ok: boolean,
    readonly reason: string | null,
    readonly tools: readonly McpTool[],
  ) {}

  /** The tools a server listed; one with no name is left out, then the list is cut, and long text is cut. */
  static answered(at: Date, listed: readonly McpToolData[]): ConnectionCheck {
    const tools = listed
      .filter((tool) => tool.name !== '')
      .slice(0, ConnectionCheck.MAX_TOOLS)
      .map((tool) => McpTool.of(tool.name, tool.description));
    return new ConnectionCheck(new Date(at), true, null, tools);
  }

  static failed(at: Date, reason: string): ConnectionCheck {
    const kept = Array.from(reason).slice(0, ConnectionCheck.MAX_REASON_LENGTH).join('');
    return new ConnectionCheck(new Date(at), false, kept, []);
  }

  static restore(data: ConnectionCheckData): ConnectionCheck {
    return new ConnectionCheck(
      new Date(data.at),
      data.ok,
      data.reason,
      data.tools.map((tool) => McpTool.restore(tool)),
    );
  }

  toData(): ConnectionCheckData {
    return {
      at: new Date(this.at),
      ok: this.ok,
      reason: this.reason,
      tools: this.tools.map((tool) => tool.toData()),
    };
  }
}
