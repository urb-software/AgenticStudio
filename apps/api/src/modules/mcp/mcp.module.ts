import { type DynamicModule, Module } from '@nestjs/common';
import { DatabaseModule } from '../../platform/database/database.module.js';
import { AddServerHandler } from './application/features/add-server/handler.js';
import { CheckServerHandler } from './application/features/check-server/handler.js';
import { ListServersHandler } from './application/features/list-servers/handler.js';
import { RemoveServerHandler } from './application/features/remove-server/handler.js';
import { UpdateServerHandler } from './application/features/update-server/handler.js';
import { CLOCK } from './application/ports/clock.js';
import { MCP_CONNECTION_CHECKER } from './application/ports/connection-checker.js';
import { MCP_SERVER_REPOSITORY } from './domain/repositories/mcp-server-repository.js';
import { AddServerEndpoint } from './entry-points/http/operator/add-server/endpoint.js';
import { CheckServerEndpoint } from './entry-points/http/operator/check-server/endpoint.js';
import { ListServersEndpoint } from './entry-points/http/operator/list-servers/endpoint.js';
import { RemoveServerEndpoint } from './entry-points/http/operator/remove-server/endpoint.js';
import { UpdateServerEndpoint } from './entry-points/http/operator/update-server/endpoint.js';
import { StreamableHttpConnectionChecker } from './infrastructure/adapters/streamable-http-connection-checker.js';
import { SystemClock } from './infrastructure/adapters/system-clock.js';
import { PrismaMcpServerRepository } from './infrastructure/repositories/prisma-mcp-server-repository.js';

/**
 * `mcp` business module: the MCP servers registered in Studio and their connection check. No
 * other module uses it yet, so it has no `contracts/` and imports no module.
 */
@Module({})
export class McpModule {
  static register(): DynamicModule {
    return {
      module: McpModule,
      imports: [DatabaseModule],
      controllers: [
        ListServersEndpoint,
        AddServerEndpoint,
        UpdateServerEndpoint,
        RemoveServerEndpoint,
        CheckServerEndpoint,
      ],
      providers: [
        ListServersHandler,
        AddServerHandler,
        UpdateServerHandler,
        RemoveServerHandler,
        CheckServerHandler,
        { provide: MCP_SERVER_REPOSITORY, useClass: PrismaMcpServerRepository },
        {
          provide: MCP_CONNECTION_CHECKER,
          useFactory: () => new StreamableHttpConnectionChecker(),
        },
        { provide: CLOCK, useClass: SystemClock },
      ],
    };
  }
}
