import type { RunSecretValues } from '../../application/ports/run-secret-values.js';

/** The known values of several sources as one list; one source failing fails the whole call. */
export class CombinedRunSecretValues implements RunSecretValues {
  constructor(private readonly sources: readonly RunSecretValues[]) {}

  async forRun(runId: string): Promise<string[]> {
    const lists = await Promise.all(this.sources.map((source) => source.forRun(runId)));
    return [...new Set(lists.flat())];
  }
}
