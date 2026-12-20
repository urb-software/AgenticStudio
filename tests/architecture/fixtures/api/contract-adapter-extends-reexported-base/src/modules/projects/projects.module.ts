import { Module } from '@nestjs/common';
import { PROJECT_DIRECTORY } from './contracts/index.js';
import { HandlerProjectDirectory } from './entry-points/contracts/project-directory.js';

@Module({ providers: [{ provide: PROJECT_DIRECTORY, useClass: HandlerProjectDirectory }] })
export class ProjectsModule {}
