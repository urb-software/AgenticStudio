import { Injectable } from '@nestjs/common';
import { ReadAgentsHandler } from '../../application/features/read-agents/handler.js';

@Injectable()
export class AgentLookup {
  constructor(private readonly read: ReadAgentsHandler) {}

  async find(name: string): Promise<string | null> {
    return (await this.read.execute({ name })).agent;
  }
}
