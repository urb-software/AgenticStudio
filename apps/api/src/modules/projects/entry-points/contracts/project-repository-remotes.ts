import { Injectable } from '@nestjs/common';
import type { ProjectRepositoryRemote, ProjectRepositoryRemotes } from '../../contracts/index.js';
import { GetRepositoryRemoteHandler } from '../../application/features/get-repository-remote/handler.js';

/** Maps another module's call to the handler and holds no rule. */
@Injectable()
export class ProjectProjectRepositoryRemotes implements ProjectRepositoryRemotes {
  constructor(private readonly handler: GetRepositoryRemoteHandler) {}

  forProject(projectId: string): Promise<ProjectRepositoryRemote> {
    return this.handler.execute({ projectId });
  }
}
