import { Injectable } from '@nestjs/common';
import type { RepositoryDisconnectSteps } from '../contracts/index.js';

@Injectable()
export class RepositoryDisconnectStepList implements RepositoryDisconnectSteps {
  async run(): Promise<void> {}
}
