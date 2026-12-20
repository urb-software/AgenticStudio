import { Module } from '@nestjs/common';
import { AGENT_RESOLUTIONS } from './contracts/index.js';
import { ReadAgentsAgentResolutions } from './entry-points/contracts/agent-resolutions.js';

@Module({ providers: [{ provide: AGENT_RESOLUTIONS, useClass: ReadAgentsAgentResolutions }] })
export class AgentsModule {}
