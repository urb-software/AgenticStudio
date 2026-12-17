export interface GetStartPointInput {
  projectId: string;
}

export type GetStartPointResult =
  { status: 'ready'; commit: string } | { status: 'project_not_found' };

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return input.projectId ? { status: 'ready', commit: 'abc' } : { status: 'project_not_found' };
  }
}
