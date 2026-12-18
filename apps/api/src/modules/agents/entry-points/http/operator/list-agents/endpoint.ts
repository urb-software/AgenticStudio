import { BASE_RULES } from '@agentic-studio/contracts';
import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiTokenRoute } from '../../../../../../platform/auth/api-token-route.js';
import { ReadAgentsHandler } from '../../../../application/features/read-agents/handler.js';
import { toAgentsRepository, toAgentSummary } from '../../shared/agent-response.js';
import { AgentListResponseDto } from './schema.js';

/** `GET /api/agents`: the operator session or any `read` API token (a global catalogue). */
@ApiTags('agents')
@Controller('agents')
export class ListAgentsEndpoint {
  constructor(private readonly handler: ReadAgentsHandler) {}

  @ApiTokenRoute('read')
  @Get()
  @ApiOperation({
    operationId: 'listAgents',
    description:
      'The agents Studio knows: a built-in Default agent per Provider, then the folders of the ' +
      'definitions Repository at its last fetched commit, each with its problems and whether it ' +
      'is usable. Computed on each request. Also the base rules every Run starts with. Rows are ' +
      'unique by `source` and `name`, not by `name` alone: a folder named like a built-in agent is ' +
      'listed as refused beside it.',
  })
  @ZodResponse({ status: 200, type: AgentListResponseDto })
  async list() {
    const result = await this.handler.execute();
    return {
      commit: result.commit,
      repository: toAgentsRepository(result.repository),
      truncated: result.truncated,
      baseRules: { version: BASE_RULES.version, text: BASE_RULES.text },
      agents: result.agents.map(toAgentSummary),
    };
  }
}
