import { Module } from '@nestjs/common';
import { PROJECT_DIRECTORY } from './contracts/index.js';
import { HandlerProjectDirectory } from './entry-points/contracts/directory/project-directory.js';

@Module({ providers: [{ provide: PROJECT_DIRECTORY, useClass: HandlerProjectDirectory }] })
export class ProjectsModule {}
