import { Module } from '@nestjs/common';
import { REPOSITORY_DISCONNECT_STEPS } from './contracts/index.js';
import { RepositoryDisconnectStepList } from './application/repository-disconnect-step-list.js';

@Module({
  providers: [{ provide: REPOSITORY_DISCONNECT_STEPS, useClass: RepositoryDisconnectStepList }],
})
export class ProjectsModule {}
