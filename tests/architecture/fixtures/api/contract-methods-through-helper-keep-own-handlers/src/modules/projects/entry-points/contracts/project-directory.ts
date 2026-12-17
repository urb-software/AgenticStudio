import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class ProjectProjectDirectory implements ProjectDirectory {
  constructor(private readonly stateHandler: GetStateHandler) {}

  async current(): Promise<string | null> {
    return (await this.read())?.state ?? null;
  }

  snapshot(): Promise<string | null> {
    return Promise.resolve(null);
  }

  private read() {
    return this.stateHandler.execute({});
  }
}
