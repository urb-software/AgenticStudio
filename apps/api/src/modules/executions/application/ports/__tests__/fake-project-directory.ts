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

  defaultAgent: ProjectDefaultAgent = { status: 'found', kind: 'code', agent: null };

  kindOf(): Promise<ProjectKind | null> {
    return Promise.resolve(this.kind);
  }

  definitionsProjectId(): Promise<string | null> {
    return Promise.resolve(this.definitionsId);
  }

  defaultAgentFor: ProjectDirectory['defaultAgentFor'] = (): Promise<ProjectDefaultAgent> =>
    Promise.resolve(this.defaultAgent);

  mergeMethodFor: ProjectDirectory['mergeMethodFor'] = (): Promise<MergeMethod> =>
    Promise.reject(new Error('Not scripted: no Run feature calls it here.'));

  projectNames(): Promise<ReadonlyMap<string, string>> {
    return Promise.resolve(new Map());
  }
}
