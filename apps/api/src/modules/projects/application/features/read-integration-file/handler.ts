import { Inject, Injectable } from '@nestjs/common';
import { InvalidEnvironmentFilePathError } from '../../../domain/errors/environment-file-errors.js';
import {
  PROJECT_REPOSITORY,
  type ProjectRepository,
} from '../../../domain/repositories/project-repository.js';
import {
  REPOSITORY_CONNECTION_REPOSITORY,
  type RepositoryConnectionRepository,
} from '../../../domain/repositories/repository-connection-repository.js';
import { EnvironmentFilePath } from '../../../domain/value-objects/environment-file-path.js';
import { isProjectId } from '../../../domain/value-objects/project-id.js';
import {
  GitCloneMissingError,
  GitOperationError,
  GitRequestRejectedError,
  GitUnsupportedPlatformError,
  REPOSITORY_GIT,
  type RepositoryGit,
} from '../../ports/repository-git.js';

export interface ReadIntegrationFileInput {
  projectId: string;
  path: string;
}

/**
 * `found`: the regular file's text and the commit it was read at. `missing`: the path is not in
 * the tree, or is no regular file. `too_large`: the file is over the largest one read.
 */
export type ReadIntegrationFileResult =
  | { status: 'found'; text: string; commit: string }
  | {
      status:
        | 'missing'
        | 'too_large'
        | 'project_not_found'
        | 'repository_not_ready'
        | 'unsupported_platform'
        | 'failed';
    };

/**
 * Reads a file at the commit the Clone holds for a `ready` Repository, never from a working tree.
 */
@Injectable()
export class ReadIntegrationFileHandler {
  constructor(
    @Inject(PROJECT_REPOSITORY) private readonly projects: ProjectRepository,
    @Inject(REPOSITORY_CONNECTION_REPOSITORY)
    private readonly repositories: RepositoryConnectionRepository,
    @Inject(REPOSITORY_GIT) private readonly git: RepositoryGit,
  ) {}

  async execute(input: ReadIntegrationFileInput): Promise<ReadIntegrationFileResult> {
    const { projectId } = input;
    let path: EnvironmentFilePath;
    try {
      path = EnvironmentFilePath.of(input.path);
    } catch (error) {
      if (error instanceof InvalidEnvironmentFilePathError) return { status: 'failed' };
      throw error;
    }
    if (!isProjectId(projectId) || !(await this.projects.findById(projectId))) {
      return { status: 'project_not_found' };
    }
    const repository = await this.repositories.find(projectId);
    if (!repository || repository.state !== 'ready' || repository.headSha === null) {
      return { status: 'repository_not_ready' };
    }
    const commit = repository.headSha;
    try {
      const read = await this.git.readFileAtCommit(
        projectId,
        commit,
        path.value,
        EnvironmentFilePath.INTEGRATION_FILE_MAX_BYTES,
      );
      return read.status === 'found' ? { status: 'found', text: read.text, commit } : read;
    } catch (error) {
      if (error instanceof GitUnsupportedPlatformError) return { status: 'unsupported_platform' };
      if (error instanceof GitCloneMissingError) return { status: 'repository_not_ready' };
      if (error instanceof GitOperationError || error instanceof GitRequestRejectedError) {
        return { status: 'failed' };
      }
      throw error;
    }
  }
}
