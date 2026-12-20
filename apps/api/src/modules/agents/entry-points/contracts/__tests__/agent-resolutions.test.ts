import { describe, expect, it, vi } from 'vitest';
import type {
  DefinitionsBlobsResult,
  DefinitionsRepositoryReads,
  DefinitionsFilesResult,
  DefinitionsTreeEntry,
  DefinitionsTreeResult,
} from '../../../../projects/contracts/index.js';
import { ReadAgentsHandler } from '../../../application/features/read-agents/handler.js';
import { AgentsReader } from '../../../application/agents-reader.js';
import { SkillsReader } from '../../../application/skills-reader.js';
import { ReadAgentsAgentResolutions } from '../agent-resolutions.js';
import {
  currentOf,
  type RepositorySnapshot,
} from '../../../application/__tests__/fake-definitions-repository.js';
import { FakeProjectDirectory } from '../../../application/__tests__/fake-project-directory.js';
const COMMIT = 'a'.repeat(40);

const entry = (name: string, provider: string, model = ''): string =>
  `---\nname: ${name}\ndescription: Does ${name}\nprovider: ${provider}\n${model}---\nInstructions of ${name}.\n`;

const file = (path: string): DefinitionsTreeEntry => ({
  path,
  kind: 'file',
  size: 10,
  executable: false,
});

function resolutions(
  files: Record<string, string>,
  snapshot: RepositorySnapshot | null,
  tree?: DefinitionsTreeResult,
) {
  const fake = {
    current: vi.fn(() => Promise.resolve(currentOf(snapshot))),
    listTree: vi.fn((): Promise<DefinitionsTreeResult> =>
      Promise.resolve(
        tree ?? { status: 'listed', entries: Object.keys(files).map(file), truncated: false },
      ),
    ),
    readFiles: vi.fn((_commit: string, paths: readonly string[]): Promise<DefinitionsFilesResult> =>
      Promise.resolve({
        status: 'read',
        files: paths.map((path) =>
          path in files
            ? {
                path,
                status: 'found' as const,
                text: files[path]!,
                size: files[path]!.length,
                binary: false,
              }
            : { path, status: 'missing' as const, size: 0 as const },
        ),
      }),
    ),
    readBlobs: vi.fn((): Promise<DefinitionsBlobsResult> =>
      Promise.resolve({ status: 'read', files: [] }),
    ),
    blobIds: vi.fn(() => Promise.reject(new Error('not used'))),
  } satisfies DefinitionsRepositoryReads;
  const projectDirectory = new FakeProjectDirectory();
  projectDirectory.defaultAgentFor = () => Promise.resolve({ status: 'project_not_found' });
  return new ReadAgentsAgentResolutions(
    new ReadAgentsHandler(new AgentsReader(fake, new SkillsReader(fake)), projectDirectory),
  );
}

const READY = { state: 'ready', commit: COMMIT } as const;

describe('ReadAgentsAgentResolutions', () => {
  it('resolves a built-in agent without a Repository: no commit, no instructions', async () => {
    const resolved = await resolutions({}, null).resolve({
      name: 'default-codex',
      at: 'last_fetched',
    });

    expect(resolved).toEqual({
      status: 'resolved',
      agent: {
        name: 'default-codex',
        source: 'built_in',
        commit: null,
        provider: 'codex',
        model: 'default',
        instructions: '',
        skills: [],
      },
    });
  });

  it('resolves a definitions agent at the commit it was read at, with its model and instructions', async () => {
    const resolved = await resolutions(
      { 'agents/reviewer/AGENT.md': entry('reviewer', 'claude_code', 'model: opus\n') },
      READY,
    ).resolve({ name: 'reviewer', at: 'last_fetched' });

    expect(resolved).toEqual({
      status: 'resolved',
      agent: {
        name: 'reviewer',
        source: 'definitions',
        commit: COMMIT,
        provider: 'claude_code',
        model: 'opus',
        instructions: 'Instructions of reviewer.\n',
        skills: [],
      },
    });
  });

  it('resolves the names of the skills the definition lists, in its order', async () => {
    const skill = (name: string) =>
      `---\nname: ${name}\ndescription: Does ${name}\n---\nHow to ${name}.\n`;
    const resolved = await resolutions(
      {
        'agents/reviewer/AGENT.md': entry('reviewer', 'codex', 'skills:\n  - notes\n  - lint\n'),
        'skills/lint/SKILL.md': skill('lint'),
        'skills/notes/SKILL.md': skill('notes'),
      },
      READY,
    ).resolve({ name: 'reviewer', at: 'last_fetched' });

    expect(resolved).toMatchObject({
      status: 'resolved',
      agent: { commit: COMMIT, skills: ['notes', 'lint'] },
    });
  });

  it('records no skills for a built-in agent named like a folder that lists some', async () => {
    const resolved = await resolutions(
      {
        'agents/default-codex/AGENT.md': entry('default-codex', 'codex', 'skills:\n  - lint\n'),
      },
      READY,
    ).resolve({ name: 'default-codex', at: 'last_fetched' });

    expect(resolved).toMatchObject({ agent: { source: 'built_in', skills: [] } });
  });

  it('refuses a folder whose definition has problems as not usable', async () => {
    const resolved = await resolutions(
      { 'agents/broken/AGENT.md': '---\nname: broken\n---\nNo provider.\n' },
      READY,
    ).resolve({ name: 'broken', at: 'last_fetched' });

    expect(resolved).toEqual({ status: 'not_usable' });
  });

  it('refuses a name no agent has as unknown', async () => {
    await expect(
      resolutions({ 'agents/reviewer/AGENT.md': entry('reviewer', 'codex') }, READY).resolve({
        name: 'nobody',
        at: 'last_fetched',
      }),
    ).resolves.toEqual({ status: 'unknown' });
  });

  it('does not find a definitions agent while no Repository is connected', async () => {
    await expect(
      resolutions({}, null).resolve({ name: 'reviewer', at: 'last_fetched' }),
    ).resolves.toEqual({
      status: 'unknown',
    });
  });

  it('keeps the built-in agent when a folder is named like it', async () => {
    const resolved = await resolutions(
      { 'agents/default-codex/AGENT.md': entry('default-codex', 'codex') },
      READY,
    ).resolve({ name: 'default-codex', at: 'last_fetched' });

    expect(resolved).toMatchObject({
      status: 'resolved',
      agent: { source: 'built_in', commit: null, instructions: '' },
    });
  });

  it('resolves a definitions agent at exactly the commit asked for', async () => {
    const other = 'b'.repeat(40);
    const resolved = await resolutions(
      { 'agents/reviewer/AGENT.md': entry('reviewer', 'codex') },
      READY,
    ).resolve({ name: 'reviewer', at: 'commit', commit: other });

    expect(resolved).toMatchObject({
      status: 'resolved',
      agent: { name: 'reviewer', source: 'definitions', commit: other },
    });
  });

  it('is not usable at a commit the Clone cannot be read at, and unknown for a missing name', async () => {
    await expect(
      resolutions({}, READY, { status: 'commit_missing' }).resolve({
        name: 'reviewer',
        at: 'commit',
        commit: COMMIT,
      }),
    ).resolves.toEqual({ status: 'not_usable' });
    await expect(
      resolutions({}, READY).resolve({ name: 'nobody', at: 'commit', commit: COMMIT }),
    ).resolves.toEqual({ status: 'unknown' });
  });
});
