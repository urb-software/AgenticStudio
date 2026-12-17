export interface GetStartPointInput {
  projectId: string;
}

export interface GetStartPointResult {
  points: import('../../../contracts/index.js').StartPoint[];
}

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return { points: input.projectId ? [{ status: 'project_not_found' }] : [] };
  }
}
