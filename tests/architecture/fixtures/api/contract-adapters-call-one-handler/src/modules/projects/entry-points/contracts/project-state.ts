import { Injectable } from '@nestjs/common';
import { GetStateHandler } from '../../application/features/get-state/handler.js';

@Injectable()
export class ProjectState {
  constructor(private readonly handler: GetStateHandler) {}

  async read(): Promise<string | null> {
    return (await this.handler.execute({}))?.state ?? null;
  }
}
