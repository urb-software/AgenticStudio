import { STATES } from '../../../contracts/index.js';

export interface GetStartPointInput {
  projectId: string;
}

export interface GetStartPointResult {
  state: (typeof STATES)[number];
}

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return { state: input.projectId ? 'ready' : 'failed' };
  }
}
