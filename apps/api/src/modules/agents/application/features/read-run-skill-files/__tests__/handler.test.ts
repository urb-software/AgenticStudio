import { describe, expect, it } from 'vitest';
import { SkillsReader } from '../../../skills-reader.js';
import { ReadRunSkillFilesHandler } from '../handler.js';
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
  return { fake, handler: new ReadRunSkillFilesHandler(new SkillsReader(fake), fake) };
}

describe('ReadRunSkillFilesHandler', () => {
  it('answers every file of the named skills, SKILL.md included, with the executable bit', async () => {
    const { handler, fake } = build(TWO_SKILLS);

    const result = await handler.execute({
      names: ['lint', 'notes'],
      commit: COMMIT,
    });

    expect(result.status).toBe('found');
    if (result.status !== 'found') return;
    expect(result.omitted).toEqual([]);
    expect(result.skills.map((skill) => skill.name)).toEqual(['lint', 'notes']);
    expect(result.skills[0]!.files.map(({ path, executable }) => ({ path, executable }))).toEqual([
      { path: 'SKILL.md', executable: false },
      { path: 'run.sh', executable: true },
    ]);
    expect(fake.readBlobs.mock.calls.map((call) => call[1])).toEqual([
      ['skills/lint/SKILL.md', 'skills/lint/run.sh'],
      ['skills/notes/SKILL.md'],
    ]);
  });

  it('answers nothing, reading nothing, for no names', async () => {
    const { handler, fake } = build(TWO_SKILLS);

    await expect(handler.execute({ names: [], commit: COMMIT })).resolves.toEqual({
      status: 'found',
      skills: [],
      omitted: [],
    });
    expect(fake.readBlobs).not.toHaveBeenCalled();
  });

  it('leaves out the skill that would pass the byte budget and every skill after it', async () => {
    // Four 1 MiB files per skill: four skills fit the budget, the fifth does not.
    const names = ['s1', 's2', 's3', 's4', 's5', 's6'];
    const entries = names.flatMap((name) => [
      file(`skills/${name}/SKILL.md`, 60),
      ...[1, 2, 3, 4].map((n) => file(`skills/${name}/data${n}.bin`, 1024 * 1024)),
    ]);
    const { handler, fake } = build({
      entries,
      texts: Object.fromEntries(names.map((name) => [`skills/${name}/SKILL.md`, SKILL(name)])),
      bytes: Object.fromEntries(entries.map((item) => [item.path, new Uint8Array([1])])),
    });

    const result = await handler.execute({ names, commit: COMMIT });

    expect(result.status === 'found' && result.skills.map((skill) => skill.name)).toEqual(
      names.slice(0, 4),
    );
    expect(result.status === 'found' && result.omitted).toEqual(['s5', 's6']);
    expect(fake.readBlobs).toHaveBeenCalledTimes(4);
  });

  it('is invalid when any named skill fails the validation, even one that would be left out', async () => {
    const { handler } = build({
      entries: [file('skills/aaa/SKILL.md', 60), file('skills/bbb/SKILL.md', 60)],
      texts: {
        'skills/aaa/SKILL.md': SKILL('aaa'),
        'skills/bbb/SKILL.md': SKILL('bbb', 'hooks: x\n'),
      },
    });

    await expect(handler.execute({ names: ['aaa', 'bbb'], commit: COMMIT })).resolves.toMatchObject(
      {
        status: 'invalid',
      },
    );
  });

  it('is unavailable when a file is gone, and unreadable when the blobs cannot be read', async () => {
    const gone = build({ ...TWO_SKILLS, bytes: {} });
    await expect(gone.handler.execute({ names: ['lint'], commit: COMMIT })).resolves.toEqual({
      status: 'unavailable',
    });

    const failed = build({ ...TWO_SKILLS, readBlobs: { status: 'failed' } });
    await expect(failed.handler.execute({ names: ['lint'], commit: COMMIT })).resolves.toEqual({
      status: 'unreadable',
    });
  });

  it('never reads the skill folders it was not asked for', async () => {
    const { handler, fake } = build(TWO_SKILLS);

    await handler.execute({ names: ['notes'], commit: COMMIT });

    expect(fake.readBlobs.mock.calls.flatMap((call) => call[1])).toEqual(['skills/notes/SKILL.md']);
  });
});
