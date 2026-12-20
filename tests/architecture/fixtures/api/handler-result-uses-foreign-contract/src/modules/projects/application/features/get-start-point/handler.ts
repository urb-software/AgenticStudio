import type { SkillFiles } from '../../../../agents/contracts/index.js';

export interface GetStartPointInput {
  projectId: string;
}

export interface GetStartPointResult {
  commit: string;
  files: SkillFiles[];
  first: SkillFiles | undefined;
}

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return { commit: input.projectId, files: [], first: undefined };
  }
}
