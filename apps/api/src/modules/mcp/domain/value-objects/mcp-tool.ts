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

  /** A name or description over its limit is cut and ends with `…`; counted in characters. */
  static of(name: string, description: string): McpTool {
    return new McpTool(
      McpTool.cut(name, McpTool.MAX_NAME_LENGTH),
      McpTool.cut(description, McpTool.MAX_DESCRIPTION_LENGTH),
    );
  }

  static restore(data: McpToolData): McpTool {
    return new McpTool(data.name, data.description);
  }

  toData(): McpToolData {
    return { name: this.name, description: this.description };
  }

  private static cut(text: string, max: number): string {
    const characters = Array.from(text);
    return characters.length > max
      ? characters.slice(0, max - 1).join('') + McpTool.CUT_MARK
      : text;
  }
}
