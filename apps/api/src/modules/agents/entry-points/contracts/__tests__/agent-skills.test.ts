import { describe, expect, it, vi } from 'vitest';
import {
  ReadRunSkillDescriptionsHandler,
  type ReadRunSkillDescriptionsResult,
} from '../../../application/features/read-run-skill-descriptions/handler.js';
import {
  ReadRunSkillFilesHandler,
  type ReadRunSkillFilesResult,
} from '../../../application/features/read-run-skill-files/handler.js';
import {
  COMMIT,
  scriptedRepository,
} from '../../../application/__tests__/scripted-skills-repository.js';
import { SkillsReader } from '../../../application/skills-reader.js';
import { ReadRunSkillsAgentSkills } from '../agent-skills.js';

function adapter(
  descriptionsResult: ReadRunSkillDescriptionsResult,
  filesResult: ReadRunSkillFilesResult,
) {
  const repository = scriptedRepository({});
  const reader = new SkillsReader(repository);
  const descriptions = new ReadRunSkillDescriptionsHandler(reader);
  const filesHandler = new ReadRunSkillFilesHandler(reader, repository);
  const describe = vi.spyOn(descriptions, 'execute').mockResolvedValue(descriptionsResult);
  const files = vi.spyOn(filesHandler, 'execute').mockResolvedValue(filesResult);
  return { describe, files, skills: new ReadRunSkillsAgentSkills(descriptions, filesHandler) };
}

describe('ReadRunSkillsAgentSkills', () => {
  const content = new Uint8Array([1]);
  const described: ReadRunSkillDescriptionsResult = {
    status: 'found',
    skills: [{ name: 'lint', description: 'Lints' }],
  };
  const filed: ReadRunSkillFilesResult = {
    status: 'found',
    skills: [{ name: 'lint', files: [{ path: 'SKILL.md', executable: false, content }] }],
    omitted: ['big'],
  };

  it('describes through the descriptions handler only: name and description', async () => {
    const { skills, describe, files } = adapter(described, filed);

    await expect(skills.describe(['lint'], COMMIT)).resolves.toEqual({
      status: 'found',
      skills: [{ name: 'lint', description: 'Lints' }],
    });
    expect(describe).toHaveBeenCalledWith({ names: ['lint'], commit: COMMIT });
    expect(files).not.toHaveBeenCalled();
  });

  it('answers the files through the files handler only, with the skills left out', async () => {
    const { skills, describe, files } = adapter(described, filed);

    await expect(skills.files(['lint'], COMMIT)).resolves.toEqual({
      status: 'found',
      skills: [{ name: 'lint', files: [{ path: 'SKILL.md', executable: false, content }] }],
      omitted: ['big'],
    });
    expect(files).toHaveBeenCalledWith({ names: ['lint'], commit: COMMIT });
    expect(describe).not.toHaveBeenCalled();
  });

  it('passes a refusal on as it is', async () => {
    const invalid: ReadRunSkillDescriptionsResult = {
      status: 'invalid',
      problems: [{ skill: 'lint', code: 'shell_line', path: 'SKILL.md' }],
    };

    await expect(
      adapter(invalid, { status: 'unavailable' }).skills.describe(['lint'], COMMIT),
    ).resolves.toEqual(invalid);
    await expect(
      adapter(described, { status: 'unavailable' }).skills.files(['lint'], COMMIT),
    ).resolves.toEqual({ status: 'unavailable' });
  });
});
