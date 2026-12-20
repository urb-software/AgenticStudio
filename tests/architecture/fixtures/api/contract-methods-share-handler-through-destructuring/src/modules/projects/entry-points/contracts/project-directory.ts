import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class HandlerProjectDirectory implements ProjectDirectory {
  constructor(private readonly stateHandler: GetStateHandler) {}

  async current(): Promise<string | null> {
    const { stateHandler } = this;
    return (await stateHandler.execute({}))?.state ?? null;
  }

  async snapshot(): Promise<string | null> {
    const { stateHandler: read } = this;
    return (await read.execute({}))?.state ?? null;
  }
}
