import type { StartPointBase } from '../../../contracts/index.js';

export interface GetStartPointInput {
  projectId: string;
}

export interface GetStartPointResult extends StartPointBase {
  remote: string;
}

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return { commit: input.projectId, remote: 'origin' };
  }
}
