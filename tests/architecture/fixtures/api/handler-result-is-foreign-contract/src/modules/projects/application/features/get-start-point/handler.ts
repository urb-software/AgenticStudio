import type { SkillFiles } from '../../../../agents/contracts/index.js';

export interface GetStartPointInput {
  projectId: string;
}

export type GetStartPointResult = SkillFiles[];

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return input.projectId ? [] : [{ path: 'a', content: 'b' }];
  }
}
