import type { SkillFiles } from '../../../../agents/contracts/index.js';

type Files = SkillFiles;
type MoreFiles = Files;

export interface GetStartPointInput {
  projectId: string;
}

export type GetStartPointResult = Omit<MoreFiles, 'content'>;

export class GetStartPointHandler {
  async execute(input: GetStartPointInput): Promise<GetStartPointResult> {
    return { path: input.projectId };
  }
}
