import { type DynamicModule, Module } from '@nestjs/common';
import { ApiTokenAccessModule } from './api-token-access.module.js';
import { ApiTokensController } from './api-tokens.controller.js';
import { ApiTokensService } from './api-tokens.service.js';

/**
 * API tokens: create and list, in the operator's session only. The `projects` module provides
 * `API_TOKEN_PROJECT_LOOKUP`; the composition root passes it in, so platform imports no module.
 */
@Module({})
export class ApiTokensModule {
  static register(projects: DynamicModule): DynamicModule {
    return {
      module: ApiTokensModule,
      imports: [ApiTokenAccessModule, projects],
      controllers: [ApiTokensController],
      providers: [ApiTokensService],
    };
  }
}
