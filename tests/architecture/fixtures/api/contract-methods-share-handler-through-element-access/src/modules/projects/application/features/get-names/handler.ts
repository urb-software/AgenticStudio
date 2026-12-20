export type GetNamesInput = Record<string, never>;

export type GetNamesResult = string[];

export class GetNamesHandler {
  async execute(_input: GetNamesInput): Promise<GetNamesResult> {
    return [];
  }
}
