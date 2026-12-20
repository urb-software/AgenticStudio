import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { GetNamesHandler } from '../../application/features/get-names/handler.js';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class HandlerProjectDirectory implements ProjectDirectory {
  constructor(
    private readonly stateHandler: GetStateHandler,
    private readonly namesHandler: GetNamesHandler,
  ) {}

  async current(): Promise<string | null> {
    return (await this.stateHandler.execute({}))?.state ?? null;
  }

  async snapshot(): Promise<string | null> {
    const state = await this.stateHandler.execute({});
    return state ? state.state : null;
  }

  names(): Promise<string[]> {
    return this.namesHandler.execute({});
  }
}
