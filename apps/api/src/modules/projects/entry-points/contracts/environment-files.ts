import { Injectable } from '@nestjs/common';
import type { EnvironmentFile } from '@agentic-studio/contracts';
import type { EnvironmentFiles } from '../../contracts/index.js';
import { GetRunEnvironmentFileHandler } from '../../application/features/get-run-environment-file/handler.js';

/**
 * The driving adapter for the agent worker's Environment file (a secret): reachable only through
 * `ENVIRONMENT_FILES`, never an operator endpoint. It maps the call to the handler and holds
 * no rule.
 */
@Injectable()
export class ProjectEnvironmentFiles implements EnvironmentFiles {
  constructor(private readonly handler: GetRunEnvironmentFileHandler) {}

  forProject(projectId: string): Promise<EnvironmentFile | null> {
    return this.handler.execute({ projectId });
  }
}
