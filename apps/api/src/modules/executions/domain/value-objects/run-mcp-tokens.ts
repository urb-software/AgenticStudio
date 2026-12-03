/**
 * The tokens of a Run's MCP servers, by server name: what the Run's one token secret holds. Its
 * text is never part of an error message.
 */
export class RunMcpTokens {
  private constructor(private readonly byName: ReadonlyMap<string, string>) {}

  static of(servers: readonly { name: string; token: string | null }[]): RunMcpTokens {
    return new RunMcpTokens(
      new Map(servers.flatMap(({ name, token }) => (token === null ? [] : [[name, token]]))),
    );
  }

  /** Reads what {@link serialize} wrote; text of another form throws without repeating it. */
  static parse(text: string): RunMcpTokens {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error('The stored MCP tokens are not valid.');
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('The stored MCP tokens are not valid.');
    }
    const entries = Object.entries(value);
    if (entries.some(([, token]) => typeof token !== 'string' || token === '')) {
      throw new Error('The stored MCP tokens are not valid.');
    }
    return new RunMcpTokens(new Map(entries as [string, string][]));
  }

  get isEmpty(): boolean {
    return this.byName.size === 0;
  }

  forServer(name: string): string | undefined {
    return this.byName.get(name);
  }

  /** Every token, by server name order. */
  values(): string[] {
    return [...this.byName.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([, token]) => token);
  }

  serialize(): string {
    return JSON.stringify(Object.fromEntries(this.byName));
  }
}
