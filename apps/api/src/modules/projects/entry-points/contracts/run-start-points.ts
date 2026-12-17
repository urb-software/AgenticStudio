import { Injectable } from '@nestjs/common';
import type { RunStartPoint, RunStartPoints } from '../../contracts/index.js';
import { GetRunStartPointHandler } from '../../application/features/get-run-start-point/handler.js';

/**
 * The driving adapter for another module's call through `contracts/`: it maps the call to the
 * handler and holds no rule.
 */
@Injectable()
export class ProjectRunStartPoints implements RunStartPoints {
  constructor(private readonly handler: GetRunStartPointHandler) {}

  async forProject(projectId: string): Promise<RunStartPoint> {
    const result = await this.handler.execute({ projectId });
    if (result.status !== 'ready') return { status: result.status };
    return {
      status: 'ready',
      startCommit: result.startCommit,
      remoteUrl: result.remoteUrl,
      integrationBranch: result.integrationBranch,
    };
  }
}
