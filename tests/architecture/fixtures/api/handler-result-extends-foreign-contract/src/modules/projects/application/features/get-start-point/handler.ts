import type { SkillFiles } from '../../../../agents/contracts/index.js';

export interface GetStartPointInput {
  projectId: string;
}

export interface GetStartPointResult extends SkillFiles {
  commit: string;
}

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return { commit: input.projectId, path: 'a', content: 'b' };
  }
}
