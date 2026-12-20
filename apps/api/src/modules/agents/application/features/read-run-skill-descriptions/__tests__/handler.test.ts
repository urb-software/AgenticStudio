import { describe, expect, it, vi } from 'vitest';
import type {
  DefinitionsBlobsResult,
  DefinitionsRepositoryReads,
  DefinitionsFilesResult,
  DefinitionsTreeEntry,
  DefinitionsTreeResult,
} from '../../../../../projects/contracts/index.js';
import { SkillsReader } from '../../../skills-reader.js';
import { ReadRunSkillDescriptionsHandler } from '../handler.js';
import { currentOf } from '../../../__tests__/fake-definitions-repository.js';

const COMMIT = 'a'.repeat(40);

const SKILL = (name: string, extra = '') =>
  `---\nname: ${name}\ndescription: Does ${name}\n${extra}---\nHow to ${name}.\n`;

const file = (path: string, size = 10, executable = false): DefinitionsTreeEntry => ({
  path,
  kind: 'file',
  size,
  executable,
});

interface Script {
  entries?: DefinitionsTreeEntry[];
  truncated?: boolean;
  tree?: DefinitionsTreeResult;
  texts?: Record<string, string>;
  bytes?: Record<string, Uint8Array>;
  readFiles?: DefinitionsFilesResult;
  readBlobs?: DefinitionsBlobsResult;
}

function build(script: Script) {
  const texts = script.texts ?? {};
  const bytes = script.bytes ?? {};
  const fake = {
    current: vi.fn(() => Promise.resolve(currentOf({ state: 'ready' as const, commit: COMMIT }))),
    listTree: vi.fn((): Promise<DefinitionsTreeResult> =>
      Promise.resolve(
        script.tree ?? {
          status: 'listed',
          entries: script.entries ?? [],
          truncated: script.truncated ?? false,
        },
      ),
    ),
    readFiles: vi.fn((_commit: string, paths: readonly string[]): Promise<DefinitionsFilesResult> =>
      Promise.resolve(
        script.readFiles ?? {
          status: 'read',
          files: paths.map((path) =>
            path in texts
              ? {
                  path,
                  status: 'found' as const,
                  text: texts[path]!,
                  size: texts[path]!.length,
                  binary: false,
                }
              : { path, status: 'missing' as const, size: 0 as const },
          ),
        },
      ),
    ),
    readBlobs: vi.fn((_commit: string, paths: readonly string[]): Promise<DefinitionsBlobsResult> =>
      Promise.resolve(
        script.readBlobs ?? {
          status: 'read',
          files: paths.map((path) =>
            path in bytes
              ? { path, status: 'found' as const, bytes: bytes[path]! }
              : { path, status: 'missing' as const },
          ),
        },
      ),
    ),
    blobIds: vi.fn(() => Promise.reject(new Error('not used'))),
  } satisfies DefinitionsRepositoryReads;
  return { fake, handler: new ReadRunSkillDescriptionsHandler(new SkillsReader(fake)) };
}

const TWO_SKILLS: Script = {
  entries: [
    file('skills/lint/SKILL.md', 60),
    file('skills/lint/run.sh', 4, true),
    file('skills/notes/SKILL.md', 60),
  ],
  texts: {
    'skills/lint/SKILL.md': SKILL('lint'),
    'skills/notes/SKILL.md': SKILL('notes'),
  },
  bytes: {
    'skills/lint/SKILL.md': new TextEncoder().encode(SKILL('lint')),
    'skills/lint/run.sh': new TextEncoder().encode('#!/b'),
    'skills/notes/SKILL.md': new TextEncoder().encode(SKILL('notes')),
  },
};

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
