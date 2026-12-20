import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../../contracts/index.js';
import { AppDirectory } from '../../application/app-directory.js';

@Injectable()
export class HandlerProjectDirectory extends AppDirectory implements ProjectDirectory {}
