import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { BaseDirectory } from './base.js';

@Injectable()
export class ProjectsDirectory extends BaseDirectory implements ProjectDirectory {}
