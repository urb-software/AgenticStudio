import { describe, expect, it } from 'vitest';
import { SkillsReader } from '../../../skills-reader.js';
import { ReadRunSkillDescriptionsHandler } from '../handler.js';
import {
  COMMIT,
  file,
  scriptedRepository,
  type Script,
  SKILL,
  TWO_SKILLS,
} from '../../../__tests__/scripted-skills-repository.js';

function build(script: Script) {
  const fake = scriptedRepository(script);
  return { fake, handler: new ReadRunSkillDescriptionsHandler(new SkillsReader(fake)) };
}

describe('ReadRunSkillDescriptionsHandler', () => {
  it('answers name and description of each named skill, in the order named', async () => {
    const { handler } = build(TWO_SKILLS);

    await expect(handler.execute({ names: ['notes', 'lint'], commit: COMMIT })).resolves.toEqual({
      status: 'found',
      skills: [
        { name: 'notes', description: 'Does notes' },
        { name: 'lint', description: 'Does lint' },
      ],
    });
  });

  it('reads nothing for no names', async () => {
    const { handler, fake } = build(TWO_SKILLS);

    await expect(handler.execute({ names: [], commit: COMMIT })).resolves.toEqual({
      status: 'found',
      skills: [],
    });
    expect(fake.listTree).not.toHaveBeenCalled();
  });

  it('is unavailable when a skill is gone at the commit, and when the commit is', async () => {
    const gone = build(TWO_SKILLS);
    await expect(
      gone.handler.execute({ names: ['lint', 'removed'], commit: COMMIT }),
    ).resolves.toEqual({
      status: 'unavailable',
    });

    const missingCommit = build({ tree: { status: 'commit_missing' } });
    await expect(
      missingCommit.handler.execute({ names: ['lint'], commit: COMMIT }),
    ).resolves.toEqual({
      status: 'unavailable',
    });
  });

  it('is unreadable, not unavailable, when Git failed', async () => {
    const { handler } = build({ tree: { status: 'failed' } });

    await expect(handler.execute({ names: ['lint'], commit: COMMIT })).resolves.toEqual({
      status: 'unreadable',
    });
  });

  it('is invalid with the problems of the skill the shared validation refuses', async () => {
    const { handler } = build({
      entries: [file('skills/lint/SKILL.md', 60)],
      texts: { 'skills/lint/SKILL.md': SKILL('lint', 'hooks: x\n') },
    });

    const result = await handler.execute({
      names: ['lint'],
      commit: COMMIT,
    });

    expect(result).toMatchObject({ status: 'invalid' });
    expect(result.status === 'invalid' && result.problems[0]).toMatchObject({ skill: 'lint' });
  });

  it('reads no file content', async () => {
    const { handler, fake } = build(TWO_SKILLS);

    await handler.execute({ names: ['lint'], commit: COMMIT });

    expect(fake.readBlobs).not.toHaveBeenCalled();
  });
});
