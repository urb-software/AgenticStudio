import { Injectable } from '@nestjs/common';
import type { ProjectDefaultAgent, ProjectDefaultAgents } from '../../contracts/index.js';
import { GetProjectDefaultAgentHandler } from '../../application/features/get-project-default-agent/handler.js';

/** The driving adapter of {@link ProjectDefaultAgents}: it maps the call to a handler. */
@Injectable()
export class ProjectProjectDefaultAgents implements ProjectDefaultAgents {
  constructor(private readonly handler: GetProjectDefaultAgentHandler) {}

  async forProject(projectId: string): Promise<ProjectDefaultAgent> {
    const result = await this.handler.execute({ projectId });
    if (result.status === 'project_not_found') return { status: 'project_not_found' };
    return {
      status: 'found',
      kind: result.kind,
      agent: result.agent,
      workflow: result.workflow,
    };
  }
}
