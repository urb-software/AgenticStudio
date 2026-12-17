import type { StartPoint as PublicStartPoint } from '../../../contracts/index.js';

export interface GetStartPointInput {
  projectId: string;
}

type Found = PublicStartPoint;

export type GetStartPointResult = Found;

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return input.projectId ? { status: 'ready', commit: 'abc' } : { status: 'project_not_found' };
  }
}
