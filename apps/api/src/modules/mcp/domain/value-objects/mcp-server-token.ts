import { mcpServerTokenProblem } from '@agentic-studio/contracts';

export class InvalidMcpServerTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidMcpServerTokenError';
  }
}

/**
 * The token of a server: 1 to 4096 printable ASCII characters without white space and without
 * `${`. Its text is never part of an error message, a log line or a view.
 */
export class McpServerToken {
  private constructor(readonly value: string) {}

  static of(raw: string): McpServerToken {
    const problem = mcpServerTokenProblem(raw);
    if (problem !== null) throw new InvalidMcpServerTokenError(problem);
    return new McpServerToken(raw);
  }
}
