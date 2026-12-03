export interface McpToolData {
  name: string;
  description: string;
}

/** A tool a server lists: its name and description, both as plain text and both bounded. */
export class McpTool {
  static readonly MAX_NAME_LENGTH = 128;
  static readonly MAX_DESCRIPTION_LENGTH = 2000;
  private static readonly CUT_MARK = '…';

  private constructor(
    readonly name: string,
    readonly description: string,
  ) {}

  /** A description over the limit is cut and ends with `…`; counted in characters, not units. */
  static of(name: string, description: string): McpTool {
    const characters = Array.from(description);
    const kept =
      characters.length > McpTool.MAX_DESCRIPTION_LENGTH
        ? characters.slice(0, McpTool.MAX_DESCRIPTION_LENGTH - 1).join('') + McpTool.CUT_MARK
        : description;
    return new McpTool(name, kept);
  }

  static restore(data: McpToolData): McpTool {
    return new McpTool(data.name, data.description);
  }

  /** Whether a listed name can be kept: not empty and at most the longest name. */
  hasKeepableName(): boolean {
    return this.name !== '' && Array.from(this.name).length <= McpTool.MAX_NAME_LENGTH;
  }

  toData(): McpToolData {
    return { name: this.name, description: this.description };
  }
}
