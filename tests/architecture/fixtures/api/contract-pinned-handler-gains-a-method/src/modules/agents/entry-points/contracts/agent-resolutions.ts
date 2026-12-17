import { Injectable } from '@nestjs/common';
import type { AgentResolutions } from '../../contracts/index.js';
import { ReadAgentsHandler } from '../../application/features/read-agents/handler.js';

@Injectable()
export class ReadAgentsAgentResolutions implements AgentResolutions {
  constructor(private readonly read: ReadAgentsHandler) {}

  async resolveForRun(name: string): Promise<string | null> {
    return (await this.read.execute({ name })).agent;
  }

  async resolveAt(commit: string, name: string): Promise<string | null> {
    return (await this.read.execute({ name, atCommit: commit })).agent;
  }

  async resolveLatest(name: string): Promise<string | null> {
    return (await this.read.execute({ name })).agent;
  }
}
