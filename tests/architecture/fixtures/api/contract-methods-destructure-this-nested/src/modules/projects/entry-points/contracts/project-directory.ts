import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class HandlerProjectDirectory implements ProjectDirectory {
  constructor(private readonly stateHandler: GetStateHandler) {}

  async current(): Promise<string | null> {
    const {
      stateHandler: { execute },
    } = this;
    return (await execute({}))?.state ?? null;
  }

  async snapshot(): Promise<string | null> {
    const {
      stateHandler: { execute },
    } = this;
    return (await execute({}))?.state ?? null;
  }
}
