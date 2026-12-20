import { Module } from '@nestjs/common';
import { GetStateHandler } from './application/features/get-state/handler.js';

@Module({ providers: [GetStateHandler] })
export class ProjectsModule {}
