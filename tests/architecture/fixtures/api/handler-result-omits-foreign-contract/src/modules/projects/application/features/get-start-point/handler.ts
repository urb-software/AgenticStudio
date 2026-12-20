import type { SkillFiles } from '../../../../agents/contracts/index.js';

export interface GetStartPointInput {
  projectId: string;
}

export type GetStartPointResult = Omit<SkillFiles, 'content'>;

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return { path: input.projectId };
  }
}
