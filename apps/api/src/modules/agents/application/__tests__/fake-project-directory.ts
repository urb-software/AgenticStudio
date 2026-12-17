import type { MergeMethod } from '@agentic-studio/contracts';
import type {
  ProjectDefaultAgent,
  ProjectDirectory,
  ProjectKind,
} from '../../../projects/contracts/index.js';

const NOT_SCRIPTED = 'Not scripted: no agents feature calls it.';

/** A scripted {@link ProjectDirectory}: a method a test does not set throws. */
export class FakeProjectDirectory implements ProjectDirectory {
  kindOf: ProjectDirectory['kindOf'] = () => Promise.reject(new Error(NOT_SCRIPTED));

  definitionsProjectId: ProjectDirectory['definitionsProjectId'] = () =>
    Promise.reject(new Error(NOT_SCRIPTED));

  defaultAgentFor: ProjectDirectory['defaultAgentFor'] = () =>
    Promise.resolve<ProjectDefaultAgent>({ status: 'found', kind: 'code', agent: null });

  mergeMethodFor(): Promise<MergeMethod> {
    return Promise.reject(new Error(NOT_SCRIPTED));
  }

  projectNames(): Promise<ReadonlyMap<string, string>> {
    return Promise.reject(new Error(NOT_SCRIPTED));
  }

  /** A directory whose Projects, by id, have these kinds; the definitions Project is the one of kind `definitions`. */
  static of(kinds: Record<string, ProjectKind>): FakeProjectDirectory {
    const directory = new FakeProjectDirectory();
    directory.kindOf = (id) => Promise.resolve(kinds[id] ?? null);
    directory.definitionsProjectId = () =>
      Promise.resolve(Object.keys(kinds).find((id) => kinds[id] === 'definitions') ?? null);
    return directory;
  }
}
