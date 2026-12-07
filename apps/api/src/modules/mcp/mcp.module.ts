import { type DynamicModule, Module } from '@nestjs/common';
import { DatabaseModule } from '../../platform/database/database.module.js';
import { SecretsModule } from '../../platform/secrets/secrets.module.js';
import { ServerTokens } from './application/server-tokens.js';
import { TakeRunServersHandler } from './application/features/take-run-servers/handler.js';
import { AddServerHandler } from './application/features/add-server/handler.js';
import { CheckServerHandler } from './application/features/check-server/handler.js';
import { ListServersHandler } from './application/features/list-servers/handler.js';
import { GetProjectServersHandler } from './application/features/get-project-servers/handler.js';
import { SetProjectServersHandler } from './application/features/set-project-servers/handler.js';
import { RemoveServerHandler } from './application/features/remove-server/handler.js';
import { UpdateServerHandler } from './application/features/update-server/handler.js';
import { SweepOrphanedServerTokensHandler } from './application/features/sweep-orphaned-server-tokens/handler.js';
import { CLOCK } from './application/ports/clock.js';
import { MCP_CONNECTION_CHECKER } from './application/ports/connection-checker.js';
import { PROJECT_MCP_SERVERS } from './contracts/index.js';
import { PROJECT_MCP_SERVERS_REPOSITORY } from './domain/repositories/project-mcp-servers-repository.js';
import { MCP_SERVER_REPOSITORY } from './domain/repositories/mcp-server-repository.js';
import { GetProjectServersEndpoint } from './entry-points/http/operator/get-project-servers/endpoint.js';
import { SetProjectServersEndpoint } from './entry-points/http/operator/set-project-servers/endpoint.js';
import { HandlerProjectMcpServers } from './entry-points/contracts/project-mcp-servers.js';
import { AddServerEndpoint } from './entry-points/http/operator/add-server/endpoint.js';
import { CheckServerEndpoint } from './entry-points/http/operator/check-server/endpoint.js';
import { ListServersEndpoint } from './entry-points/http/operator/list-servers/endpoint.js';
import { RemoveServerEndpoint } from './entry-points/http/operator/remove-server/endpoint.js';
import { UpdateServerEndpoint } from './entry-points/http/operator/update-server/endpoint.js';
import {
  SERVER_TOKEN_SWEEP_SETTINGS,
  ServerTokenSweepScheduler,
} from './entry-points/schedulers/server-token-sweep.js';
import { StreamableHttpConnectionChecker } from './infrastructure/adapters/streamable-http-connection-checker.js';
import { SystemClock } from './infrastructure/adapters/system-clock.js';
import { PrismaProjectMcpServersRepository } from './infrastructure/repositories/prisma-project-mcp-servers-repository.js';
import { PrismaMcpServerRepository } from './infrastructure/repositories/prisma-mcp-server-repository.js';

/**
 * `mcp` business module: the MCP servers registered in Studio, their connection check and the
 * servers switched on per project. It reads projects through their contracts and gives
 * `executions` the servers of a project through {@link PROJECT_MCP_SERVERS}.
 */
@Module({})
export class McpModule {
  static register(projects: DynamicModule): DynamicModule {
    return {
      module: McpModule,
      imports: [DatabaseModule, SecretsModule, projects],
      controllers: [
        ListServersEndpoint,
        AddServerEndpoint,
        UpdateServerEndpoint,
        RemoveServerEndpoint,
        CheckServerEndpoint,
        GetProjectServersEndpoint,
        SetProjectServersEndpoint,
      ],
      providers: [
        ListServersHandler,
        AddServerHandler,
        UpdateServerHandler,
        RemoveServerHandler,
        CheckServerHandler,
        GetProjectServersHandler,
        SetProjectServersHandler,
        TakeRunServersHandler,
        SweepOrphanedServerTokensHandler,
        { provide: SERVER_TOKEN_SWEEP_SETTINGS, useValue: { intervalMs: 15 * 60 * 1000 } },
        ServerTokenSweepScheduler,
        ServerTokens,
        { provide: PROJECT_MCP_SERVERS, useClass: HandlerProjectMcpServers },
        {
          provide: PROJECT_MCP_SERVERS_REPOSITORY,
          useClass: PrismaProjectMcpServersRepository,
        },
        { provide: MCP_SERVER_REPOSITORY, useClass: PrismaMcpServerRepository },
        {
          provide: MCP_CONNECTION_CHECKER,
          useFactory: () => new StreamableHttpConnectionChecker(),
        },
        { provide: CLOCK, useClass: SystemClock },
      ],
      exports: [PROJECT_MCP_SERVERS],
    };
  }
}
