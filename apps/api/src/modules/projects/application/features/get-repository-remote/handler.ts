import { Inject, Injectable } from '@nestjs/common';
import {
  PROJECT_REPOSITORY,
  type ProjectRepository,
} from '../../../domain/repositories/project-repository.js';
import {
  REPOSITORY_CONNECTION_REPOSITORY,
  type RepositoryConnectionRepository,
} from '../../../domain/repositories/repository-connection-repository.js';
import { isProjectId } from '../../../domain/value-objects/project-id.js';

export interface GetRepositoryRemoteInput {
  projectId: string;
}

export type GetRepositoryRemoteResult =
  | { status: 'found'; remoteUrl: string }
  | { status: 'project_not_found' }
  | { status: 'no_repository' };

/** The remote as connected, in any state of the Repository: reading it needs no Clone. */
@Injectable()
export class GetRepositoryRemoteHandler {
  constructor(
    @Inject(PROJECT_REPOSITORY) private readonly projects: ProjectRepository,
    @Inject(REPOSITORY_CONNECTION_REPOSITORY)
    private readonly repositories: RepositoryConnectionRepository,
  ) {}

  async execute(input: GetRepositoryRemoteInput): Promise<GetRepositoryRemoteResult> {
    const { projectId } = input;
    if (!isProjectId(projectId) || !(await this.projects.findById(projectId))) {
      return { status: 'project_not_found' };
    }
    const repository = await this.repositories.find(projectId);
    if (!repository) return { status: 'no_repository' };
    return { status: 'found', remoteUrl: repository.url };
  }
}
