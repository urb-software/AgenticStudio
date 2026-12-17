import { type DynamicModule, Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { API_TOKEN_STORE } from './api-token-store.js';
import { ApiTokensController } from './api-tokens.controller.js';
import { API_TOKEN_CLOCK, ApiTokensService } from './api-tokens.service.js';
import { PrismaApiTokenStore } from './prisma-api-token-store.js';

/**
 * API tokens: create and list, in the operator's session only. The `projects` module provides
 * `API_TOKEN_PROJECT_LOOKUP`; the composition root passes it in, so platform imports no module.
 */
@Module({})
export class ApiTokensModule {
  static register(projects: DynamicModule): DynamicModule {
    return {
      module: ApiTokensModule,
      imports: [DatabaseModule, projects],
      controllers: [ApiTokensController],
      providers: [
        { provide: API_TOKEN_STORE, useClass: PrismaApiTokenStore },
        { provide: API_TOKEN_CLOCK, useValue: () => new Date() },
        ApiTokensService,
      ],
    };
  }
}
