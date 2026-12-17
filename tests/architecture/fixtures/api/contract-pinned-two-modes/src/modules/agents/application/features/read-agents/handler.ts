export interface ReadAgentsInput {
  name?: string;
  atCommit?: string;
}

export type ReadAgentsResult = { agent: string | null };

export class ReadAgentsHandler {
  async execute(_input: ReadAgentsInput): Promise<ReadAgentsResult> {
    return { agent: null };
  }
}
