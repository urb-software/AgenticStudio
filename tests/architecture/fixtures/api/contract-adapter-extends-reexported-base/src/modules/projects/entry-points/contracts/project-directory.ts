import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { BaseDirectory } from './base.js';

@Injectable()
export class ProjectProjectDirectory extends BaseDirectory implements ProjectDirectory {}
