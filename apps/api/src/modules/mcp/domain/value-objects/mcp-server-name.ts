export class InvalidMcpServerNameError extends Error {
  constructor() {
    super(
      'A server name starts with a lower-case letter and has only lower-case letters, digits and ' +
        `"-", at most ${McpServerName.MAX_LENGTH} characters.`,
    );
    this.name = 'InvalidMcpServerNameError';
  }
}

/**
 * The name a server is registered under. Agent CLIs build tool names as `mcp__<server>__<tool>`,
 * so a name has no underscore; it is lower-case, so two names never differ only by case.
 */
export class McpServerName {
  static readonly MAX_LENGTH = 32;
  static readonly PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

  private constructor(readonly value: string) {}

  static of(raw: string): McpServerName {
    if (!McpServerName.PATTERN.test(raw)) throw new InvalidMcpServerNameError();
    return new McpServerName(raw);
  }

  /** Rebuilds a name the store holds; it was checked when it was kept. */
  static restore(value: string): McpServerName {
    return new McpServerName(value);
  }
}
