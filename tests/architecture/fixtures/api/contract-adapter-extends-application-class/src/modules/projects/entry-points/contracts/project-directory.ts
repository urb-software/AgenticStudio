import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { AppDirectory } from '../../application/app-directory.js';

@Injectable()
export class ProjectsDirectory extends AppDirectory implements ProjectDirectory {}
