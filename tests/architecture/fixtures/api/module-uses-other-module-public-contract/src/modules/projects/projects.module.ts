import { Module } from '@nestjs/common';
import { SHELF_LOOKUP } from './contracts/index.js';
import { ProjectShelfLookup } from './entry-points/contracts/shelf-lookup.js';

@Module({ providers: [{ provide: SHELF_LOOKUP, useClass: ProjectShelfLookup }] })
export class ProjectsModule {}
