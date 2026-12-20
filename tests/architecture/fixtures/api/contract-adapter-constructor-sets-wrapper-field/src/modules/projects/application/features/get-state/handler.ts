export type GetStateInput = Record<string, never>;

export type GetStateResult = { state: string } | null;

export class GetStateHandler {
  async execute(_input: GetStateInput): Promise<GetStateResult> {
    return { state: 'ready' };
  }
}
