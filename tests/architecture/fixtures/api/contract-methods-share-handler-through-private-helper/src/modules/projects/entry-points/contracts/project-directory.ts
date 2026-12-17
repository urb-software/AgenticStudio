import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class ProjectProjectDirectory implements ProjectDirectory {
  constructor(private readonly stateHandler: GetStateHandler) {}

  current(): Promise<string | null> {
    return this.load();
  }

  snapshot(): Promise<string | null> {
    return this.load();
  }

  private async load(): Promise<string | null> {
    return (await this.stateHandler.execute({}))?.state ?? null;
  }
}
