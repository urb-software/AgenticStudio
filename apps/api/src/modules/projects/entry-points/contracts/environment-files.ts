import { Injectable } from '@nestjs/common';
import type { EnvironmentFile } from '@agentic-studio/contracts';
import type { EnvironmentFiles } from '../../contracts/index.js';
import { GetEnvironmentFileContentHandler } from '../../application/features/get-environment-file-content/handler.js';

/** A Project's Environment file is a secret: only `ENVIRONMENT_FILES` reaches it, never an operator endpoint. */
@Injectable()
export class ProjectEnvironmentFiles implements EnvironmentFiles {
  constructor(private readonly handler: GetEnvironmentFileContentHandler) {}

  forProject(projectId: string): Promise<EnvironmentFile | null> {
    return this.handler.execute({ projectId });
  }
}
