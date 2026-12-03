/** How many servers Studio keeps. */
export class McpServerLimit {
  static readonly MAX_SERVERS = 50;

  private constructor(readonly max: number) {}

  static standard(): McpServerLimit {
    return new McpServerLimit(McpServerLimit.MAX_SERVERS);
  }

  /** Whether one more server fits when `count` are registered. */
  allowsAnother(count: number): boolean {
    return count < this.max;
  }
}
