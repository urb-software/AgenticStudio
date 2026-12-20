import { Injectable, Logger } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class ProjectProjectDirectory implements ProjectDirectory {
  private readonly logger = new Logger('x', { h: () => this.stateHandler } as never);

  constructor(private readonly stateHandler: GetStateHandler) {}

  async current(): Promise<string | null> {
    return (await this.stateHandler.execute({}))?.state ?? null;
  }

  async snapshot(): Promise<string | null> {
    return null;
  }
}
