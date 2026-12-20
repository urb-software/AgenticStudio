import { Inject, Injectable } from '@nestjs/common';
import {
  ENVIRONMENT_FILE_REPOSITORY,
  type EnvironmentFileRepository,
} from '../../../domain/repositories/environment-file-repository.js';
import { isProjectId } from '../../../domain/value-objects/project-id.js';
import {
  ENVIRONMENT_FILE_CONTENTS,
  type EnvironmentFileContents,
} from '../../ports/environment-file-contents.js';

export interface GetWorkerEnvironmentFileInput {
  projectId: string;
}

export type GetWorkerEnvironmentFileResult = { path: string; content: string } | null;

/**
 * Returns the content (a secret): for `executions` only, never an operator endpoint.
 */
@Injectable()
export class GetWorkerEnvironmentFileHandler {
  constructor(
    @Inject(ENVIRONMENT_FILE_REPOSITORY) private readonly files: EnvironmentFileRepository,
    @Inject(ENVIRONMENT_FILE_CONTENTS) private readonly contents: EnvironmentFileContents,
  ) {}

  async execute(input: GetWorkerEnvironmentFileInput): Promise<GetWorkerEnvironmentFileResult> {
    const { projectId } = input;
    if (!isProjectId(projectId)) return null;
    // Twice at most: a content replaced between reading the row and the content is read again
    // from the new row.
    for (let attempt = 0; attempt < 2; attempt++) {
      const file = await this.files.find(projectId);
      if (!file) return null;
      const content = await this.contents.read(file.secretRef);
      if (content !== null) return { path: file.path, content };
    }
    throw new Error("The project's Environment file content is missing.");
  }
}
