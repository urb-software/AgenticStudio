import { Injectable } from '@nestjs/common';
import type { RunSkillsReadFailure } from '../../run-skills-failure.js';
import { SkillsReader } from '../../skills-reader.js';

export interface ReadRunSkillDescriptionsInput {
  /** The Run's recorded skill names, in its order. */
  names: readonly string[];
  /** The Run's recorded commit. */
  commit: string;
}

export type ReadRunSkillDescriptionsResult =
  { status: 'found'; skills: { name: string; description: string }[] } | RunSkillsReadFailure;

/**
 * The name and description of each skill a Run recorded, read at the commit it recorded and
 * judged by the shared validation. No file content is read.
 */
@Injectable()
export class ReadRunSkillDescriptionsHandler {
  constructor(private readonly skills: SkillsReader) {}

  async execute(input: ReadRunSkillDescriptionsInput): Promise<ReadRunSkillDescriptionsResult> {
    const judged = await this.skills.judgeNamed(input.names, input.commit);
    if (judged.status !== 'found') return judged;
    return {
      status: 'found',
      skills: judged.views.map((view) => ({
        name: view.name,
        description: view.description ?? '',
      })),
    };
  }
}
