import type { MergeMethod } from '@agentic-studio/contracts';
import type {
  ProjectDefaultAgent,
  ProjectDirectory,
  ProjectKind,
} from '../../../../projects/contracts/index.js';

/** A scripted {@link ProjectDirectory}: every Project is an ordinary one unless a test says otherwise. */
export class FakeProjectDirectory implements ProjectDirectory {
  kind: ProjectKind | null = 'code';

  definitionsId: string | null = null;

  /** The names of the projects `projectNames` knows, by id. */
  names = new Map<string, string>();

  kindOf(): Promise<ProjectKind | null> {
    return Promise.resolve(this.kind);
  }

  definitionsProjectId(): Promise<string | null> {
    return Promise.resolve(this.definitionsId);
  }

  projectNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return Promise.resolve(
      new Map(ids.flatMap((id) => (this.names.has(id) ? [[id, this.names.get(id)!]] : []))),
    );
  }

  defaultAgentFor(): Promise<ProjectDefaultAgent> {
    return Promise.reject(new Error('Not scripted: no Preview feature calls it.'));
  }

  mergeMethodFor(): Promise<MergeMethod> {
    return Promise.reject(new Error('Not scripted: no Preview feature calls it.'));
  }
}
