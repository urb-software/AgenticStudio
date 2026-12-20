import { Module } from '@nestjs/common';
import { PROJECT_DIRECTORY } from './contracts/index.js';
import { GetStateHandler } from './application/features/get-state/handler.js';
import { ProjectsDirectory } from './entry-points/contracts/project-directory.js';

@Module({
  providers: [
    GetStateHandler,
    {
      provide: PROJECT_DIRECTORY,
      useFactory: (state: GetStateHandler) => new ProjectsDirectory(state),
      inject: [GetStateHandler],
    },
  ],
})
export class ProjectsModule {}
