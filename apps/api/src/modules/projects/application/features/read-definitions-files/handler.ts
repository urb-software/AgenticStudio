import { Inject, Injectable } from '@nestjs/common';
import {
  PROJECT_REPOSITORY,
  type ProjectRepository,
} from '../../../domain/repositories/project-repository.js';
import {
  REPOSITORY_CONNECTION_REPOSITORY,
  type RepositoryConnectionRepository,
} from '../../../domain/repositories/repository-connection-repository.js';
import {
  GitCloneMissingError,
  GitCommitMissingError,
  GitOperationError,
  GitRequestRejectedError,
  GitUnsupportedPlatformError,
  REPOSITORY_GIT,
  type RepositoryGit,
} from '../../ports/repository-git.js';

export interface ReadDefinitionsFilesInput {
  commit: string;
  paths: readonly string[];
  maxBytes: number;
}

/**
 * `missing`: no regular file at the path. `too_large`: over the `maxBytes` of the read. `size` is
 * the file's size in bytes (0 for `missing`). `binary`: a NUL byte, or bytes that are not UTF-8.
 */
export type ReadDefinitionsFile =
  | { path: string; status: 'found'; text: string; size: number; binary: boolean }
  | { path: string; status: 'too_large'; size: number }
  | { path: string; status: 'missing'; size: 0 };

export type ReadDefinitionsFilesResult =
  | { status: 'read'; files: ReadDefinitionsFile[] }
  | {
      status: 'repository_not_ready' | 'unsupported_platform' | 'commit_missing' | 'failed';
    };

/**
 * Reads files of the definitions Project's Clone at a commit, from Git's object store: no
 * checkout and no working-tree change. A path that names no regular file is `missing`.
 */
@Injectable()
export class ReadDefinitionsFilesHandler {
  constructor(
    @Inject(PROJECT_REPOSITORY) private readonly projects: ProjectRepository,
    @Inject(REPOSITORY_CONNECTION_REPOSITORY)
    private readonly repositories: RepositoryConnectionRepository,
    @Inject(REPOSITORY_GIT) private readonly git: RepositoryGit,
  ) {}

  async execute(input: ReadDefinitionsFilesInput): Promise<ReadDefinitionsFilesResult> {
    const project = await this.projects.findDefinitions();
    if (!project || !(await this.repositories.find(project.id))) {
      return { status: 'repository_not_ready' };
    }
    try {
      const reads = await this.git.readFilesAtCommit(
        project.id,
        input.commit,
        input.paths,
        input.maxBytes,
      );
      return {
        status: 'read',
        files: reads.map(({ path, outcome, size, binary }): ReadDefinitionsFile => {
          if (outcome.status === 'found')
            return { path, status: 'found', text: outcome.text, size, binary };
          if (outcome.status === 'too_large') return { path, status: 'too_large', size };
          return { path, status: 'missing', size: 0 };
        }),
      };
    } catch (error) {
      if (error instanceof GitUnsupportedPlatformError) return { status: 'unsupported_platform' };
      if (error instanceof GitCloneMissingError) return { status: 'repository_not_ready' };
      if (error instanceof GitCommitMissingError) return { status: 'commit_missing' };
      if (error instanceof GitOperationError || error instanceof GitRequestRejectedError) {
        return { status: 'failed' };
      }
      throw error;
    }
  }
}
