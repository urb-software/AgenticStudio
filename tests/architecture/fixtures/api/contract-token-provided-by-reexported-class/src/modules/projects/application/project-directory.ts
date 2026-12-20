import { Injectable } from '@nestjs/common';
import type { ProjectDirectory } from '../contracts/index.js';

@Injectable()
export class HandlerProjectDirectory implements ProjectDirectory {
  async current(): Promise<string | null> {
    return null;
  }

  async snapshot(): Promise<string | null> {
    return null;
  }
}
