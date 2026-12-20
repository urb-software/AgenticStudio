import { Module } from '@nestjs/common';
import { PROJECT_DIRECTORY } from './contracts/index.js';
import { ProjectsDirectory } from './entry-points/http/project-directory.js';

@Module({ providers: [{ provide: PROJECT_DIRECTORY, useClass: ProjectsDirectory }] })
export class ProjectsModule {}
