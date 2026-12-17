import type { StartPoint } from '../../../contracts/index.js';

export interface GetStartPointInput {
  projectId: string;
}

export type GetStartPointResult = StartPoint;

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return input.projectId ? { status: 'ready', commit: 'abc' } : { status: 'project_not_found' };
  }
}
