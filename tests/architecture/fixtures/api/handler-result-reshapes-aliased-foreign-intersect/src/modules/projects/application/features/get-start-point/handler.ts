import type { SkillFiles } from '../../../../agents/contracts/index.js';

type Files = SkillFiles;

export interface GetStartPointInput {
  projectId: string;
}

export type GetStartPointResult = Files & { commit: string };

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return { commit: input.projectId, path: 'a', content: 'b' };
  }
}
