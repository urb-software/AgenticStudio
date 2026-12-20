import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { AppDirectory } from '../../application/app-directory.js';

@Injectable()
export class ProjectProjectDirectory extends AppDirectory implements ProjectDirectory {}
