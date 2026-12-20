import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class HandlerProjectDirectory implements ProjectDirectory {
  private readonly wrapped: { run: () => Promise<unknown> };

  constructor(private readonly stateHandler: GetStateHandler) {
    this.wrapped = { run: () => this.stateHandler.execute({}) };
  }

  async current(): Promise<string | null> {
    return (await this.stateHandler.execute({}))?.state ?? null;
  }

  async snapshot(): Promise<string | null> {
    return null;
  }
}
