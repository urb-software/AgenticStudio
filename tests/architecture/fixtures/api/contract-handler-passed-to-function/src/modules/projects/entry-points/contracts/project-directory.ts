import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

async function readState(handler: GetStateHandler): Promise<string | null> {
  return (await handler.execute({}))?.state ?? null;
}

@Injectable()
export class ProjectProjectDirectory implements ProjectDirectory {
  constructor(private readonly stateHandler: GetStateHandler) {}

  current(): Promise<string | null> {
    return readState(this.stateHandler);
  }

  async snapshot(): Promise<string | null> {
    return null;
  }
}
