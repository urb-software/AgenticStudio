import { Injectable } from '@nestjs/common';
import { ReadRunSkillDescriptionsHandler } from '../../application/features/read-run-skill-descriptions/handler.js';
import { ReadRunSkillFilesHandler } from '../../application/features/read-run-skill-files/handler.js';
import type { RunSkillsReadFailure } from '../../application/run-skills-failure.js';
import type {
  AgentSkills,
  RunSkillDescriptionsRead,
  RunSkillFilesRead,
  RunSkillsFailure,
} from '../../contracts/index.js';

/** The driving adapter of {@link AgentSkills}: it maps each call to its handler and holds no rule. */
@Injectable()
export class ReadRunSkillsAgentSkills implements AgentSkills {
  constructor(
    private readonly descriptionsHandler: ReadRunSkillDescriptionsHandler,
    private readonly filesHandler: ReadRunSkillFilesHandler,
  ) {}

  async describe(names: readonly string[], commit: string): Promise<RunSkillDescriptionsRead> {
    const read = await this.descriptionsHandler.execute({ names, commit });
    if (read.status !== 'found') return failure(read);
    return {
      status: 'found',
      skills: read.skills.map(({ name, description }) => ({ name, description })),
    };
  }

  async files(names: readonly string[], commit: string): Promise<RunSkillFilesRead> {
    const read = await this.filesHandler.execute({ names, commit });
    if (read.status !== 'found') return failure(read);
    return {
      status: 'found',
      skills: read.skills.map(({ name, files }) => ({
        name,
        files: files.map(({ path, executable, content }) => ({ path, executable, content })),
      })),
      omitted: read.omitted,
    };
  }
}

function failure(read: RunSkillsReadFailure): RunSkillsFailure {
  switch (read.status) {
    case 'invalid':
      return {
        status: 'invalid',
        problems: read.problems.map(({ skill, code, path }) => ({ skill, code, path })),
      };
    case 'unavailable':
      return { status: 'unavailable' };
    case 'unreadable':
      return { status: 'unreadable' };
  }
}
