import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class ProjectProjectDirectory implements ProjectDirectory {
  constructor(private readonly stateHandler: GetStateHandler) {}

  current = async (): Promise<string | null> =>
    (await this.stateHandler.execute({}))?.state ?? null;

  snapshot = async (): Promise<string | null> =>
    (await this.stateHandler.execute({}))?.state ?? null;
}
