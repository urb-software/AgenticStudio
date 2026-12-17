import { Injectable } from '@nestjs/common';
import type { MergeMethod } from '@agentic-studio/contracts';
import type { ProjectDefaultAgent, ProjectDirectory, ProjectKind } from '../../contracts/index.js';
import { GetDefinitionsProjectIdHandler } from '../../application/features/get-definitions-project-id/handler.js';
import { GetProjectDefaultAgentHandler } from '../../application/features/get-project-default-agent/handler.js';
import { GetProjectKindHandler } from '../../application/features/get-project-kind/handler.js';
import { GetProjectNamesHandler } from '../../application/features/get-project-names/handler.js';
import { GetRunMergeMethodHandler } from '../../application/features/get-run-merge-method/handler.js';

/**
 * The driving adapter of {@link ProjectDirectory}: it maps each call to its own handler and holds
 * no rule.
 */
@Injectable()
export class ProjectProjectDirectory implements ProjectDirectory {
  constructor(
    private readonly kind: GetProjectKindHandler,
    private readonly definitions: GetDefinitionsProjectIdHandler,
    private readonly defaultAgent: GetProjectDefaultAgentHandler,
    private readonly mergeMethod: GetRunMergeMethodHandler,
    private readonly names: GetProjectNamesHandler,
  ) {}

  kindOf(projectId: string): Promise<ProjectKind | null> {
    return this.kind.execute({ projectId });
  }

  definitionsProjectId(): Promise<string | null> {
    return this.definitions.execute();
  }

  async defaultAgentFor(projectId: string): Promise<ProjectDefaultAgent> {
    const result = await this.defaultAgent.execute({ projectId });
    if (result.status === 'project_not_found') return { status: 'project_not_found' };
    return {
      status: 'found',
      kind: result.kind,
      agent: result.agent,
      workflow: result.workflow,
    };
  }

  mergeMethodFor(projectId: string): Promise<MergeMethod> {
    return this.mergeMethod.execute({ projectId });
  }

  projectNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return this.names.execute({ ids });
  }
}
