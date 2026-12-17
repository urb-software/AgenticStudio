import type { EnvironmentFile } from '@agentic-studio/contracts';
import type { EnvironmentFiles } from '../../../../projects/contracts/index.js';

/** A scripted {@link EnvironmentFiles}: the file each Project holds, or none. */
export class InMemoryRunEnvironmentFiles implements EnvironmentFiles {
  readonly files = new Map<string, EnvironmentFile>();
  failWith: Error | undefined;

  forProject(projectId: string): Promise<EnvironmentFile | null> {
    if (this.failWith) return Promise.reject(this.failWith);
    return Promise.resolve(this.files.get(projectId) ?? null);
  }
}
