import { describe, expect, it, vi } from 'vitest';
import type { GetDefinitionsRepositoryStateHandler } from '../../../application/features/get-definitions-repository-state/handler.js';
import type { GetPreviewSourceStatusHandler } from '../../../application/features/get-preview-source-status/handler.js';
import type { GetProjectNamesHandler } from '../../../application/features/get-project-names/handler.js';
import type { ListDefinitionsTreeHandler } from '../../../application/features/list-definitions-tree/handler.js';
import type { OpenPreviewArchiveHandler } from '../../../application/features/open-preview-archive/handler.js';
import type { ReadDefinitionsBlobIdsHandler } from '../../../application/features/read-definitions-blob-ids/handler.js';
import type { ReadDefinitionsBlobsHandler } from '../../../application/features/read-definitions-blobs/handler.js';
import type { ReadDefinitionsFilesHandler } from '../../../application/features/read-definitions-files/handler.js';
import type { ReadIntegrationFileHandler } from '../../../application/features/read-integration-file/handler.js';
import type { FetchForReviewHandler } from '../../../application/features/fetch-for-review/handler.js';
import type { FetchRepositoryHandler } from '../../../application/features/fetch-repository/handler.js';
import type { GetDefinitionsProjectIdHandler } from '../../../application/features/get-definitions-project-id/handler.js';
import type { GetProjectKindHandler } from '../../../application/features/get-project-kind/handler.js';
import type { GetReviewSupportHandler } from '../../../application/features/get-review-support/handler.js';
import type { GetRunMergeMethodHandler } from '../../../application/features/get-run-merge-method/handler.js';
import type { GetRunStartPointHandler } from '../../../application/features/get-run-start-point/handler.js';
import type { MergeDiffHandler } from '../../../application/features/merge-diff/handler.js';
import type { GetProjectDefaultAgentHandler } from '../../../application/features/get-project-default-agent/handler.js';
import type { GetRepositoryRemoteHandler } from '../../../application/features/get-repository-remote/handler.js';
import type { PublishDefinitionsHandler } from '../../../application/features/publish-definitions/handler.js';
import { ProjectDefinitionsRepository } from '../definitions-repository.js';
import { ProjectDefinitionsPublish } from '../definitions-publish.js';
import { ProjectApiTokenLookup } from '../api-token-project-lookup.js';
import { ProjectProjectDirectory } from '../project-directory.js';
import { ProjectProjectRepositories } from '../project-repositories.js';

function handler<T>(answer: unknown): T {
  return { execute: vi.fn().mockResolvedValue(answer) } as unknown as T;
}

function definitionsFiles(answers: {
  tree?: unknown;
  files?: unknown;
  blobs?: unknown;
  blobIds?: unknown;
}) {
  return new ProjectDefinitionsRepository(
    handler<GetDefinitionsRepositoryStateHandler>(null),
    handler<ListDefinitionsTreeHandler>(answers.tree),
    handler<ReadDefinitionsFilesHandler>(answers.files),
    handler<ReadDefinitionsBlobsHandler>(answers.blobs),
    handler<ReadDefinitionsBlobIdsHandler>(answers.blobIds),
  );
}

function projectRepositories(answers: {
  status?: unknown;
  read?: unknown;
  archive?: unknown;
  remote?: unknown;
}) {
  return new ProjectProjectRepositories(
    handler<GetRunStartPointHandler>(null),
    handler<GetRepositoryRemoteHandler>(answers.remote),
    handler<GetPreviewSourceStatusHandler>(answers.status),
    handler<ReadIntegrationFileHandler>(answers.read),
    handler<OpenPreviewArchiveHandler>(answers.archive),
    handler<FetchRepositoryHandler>(null),
    handler<GetReviewSupportHandler>(null),
    handler<FetchForReviewHandler>(null),
    handler<MergeDiffHandler>(null),
  );
}

function projectDirectory(answers: { defaultAgent?: unknown }) {
  return new ProjectProjectDirectory(
    handler<GetProjectKindHandler>(null),
    handler<GetDefinitionsProjectIdHandler>(null),
    handler<GetProjectDefaultAgentHandler>(answers.defaultAgent),
    handler<GetRunMergeMethodHandler>(null),
    handler<GetProjectNamesHandler>(new Map()),
  );
}

describe('the definitions Repository adapter maps each handler result', () => {
  it('maps a listed tree entry by entry', async () => {
    const adapter = definitionsFiles({
      tree: {
        status: 'listed',
        entries: [
          { path: 'agents/a/run.sh', kind: 'file', size: 5, executable: true },
          { path: 'agents/a/AGENT.md', kind: 'file', size: 2 },
        ],
        truncated: true,
      },
    });

    const result = await adapter.listTree('c1');

    expect(result).toEqual({
      status: 'listed',
      entries: [
        { path: 'agents/a/run.sh', kind: 'file', size: 5, executable: true },
        { path: 'agents/a/AGENT.md', kind: 'file', size: 2 },
      ],
      truncated: true,
    });
    if (result.status === 'listed') expect('executable' in result.entries[1]!).toBe(false);
  });

  it('maps every read file outcome and a failure', async () => {
    const files = [
      { path: 'a', status: 'found', text: 'x', size: 1, binary: false },
      { path: 'b', status: 'too_large', size: 9 },
      { path: 'c', status: 'missing', size: 0 },
    ];

    await expect(
      definitionsFiles({ files: { status: 'read', files } }).readFiles('c1', [], 10),
    ).resolves.toEqual({ status: 'read', files });
    await expect(
      definitionsFiles({ files: { status: 'commit_missing' } }).readFiles('c1', [], 10),
    ).resolves.toEqual({ status: 'commit_missing' });
  });

  it('maps blobs and blob ids', async () => {
    const bytes = new Uint8Array([1]);
    const blobs = [
      { path: 'a', status: 'found', bytes },
      { path: 'b', status: 'too_large' },
    ];
    const blobIds = [{ path: 'a', blob: 'abc', executable: false }];

    await expect(
      definitionsFiles({ blobs: { status: 'read', files: blobs } }).readBlobs('c1', [], 10),
    ).resolves.toEqual({ status: 'read', files: blobs });
    await expect(
      definitionsFiles({ blobIds: { status: 'read', blobs: blobIds } }).blobIds('c1', []),
    ).resolves.toEqual({ status: 'read', blobs: blobIds });
  });
});

describe('the Project repositories adapter maps each handler result', () => {
  it('maps the status, the integration file and a refused archive', async () => {
    const fetchedAt = new Date();

    await expect(
      projectRepositories({
        status: { status: 'ready', commit: 'c1', fetchedAt },
      }).previewSourceStatus('p'),
    ).resolves.toEqual({ status: 'ready', commit: 'c1', fetchedAt });
    await expect(
      projectRepositories({ status: { status: 'no_repository' } }).previewSourceStatus('p'),
    ).resolves.toEqual({ status: 'no_repository' });
    await expect(
      projectRepositories({
        read: { status: 'found', text: 'x', commit: 'c1' },
      }).readIntegrationFile('p', 'a'),
    ).resolves.toEqual({ status: 'found', text: 'x', commit: 'c1' });
    await expect(
      projectRepositories({ archive: { status: 'too_large' } }).openArchive('p', 'c1', 1),
    ).resolves.toEqual({ status: 'too_large' });
  });

  it('closes a ready archive through the handler result', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const chunks = (async function* () {})();
    const opened = await projectRepositories({
      archive: { status: 'ready', sizeBytes: 3, chunks, close },
    }).openArchive('p', 'c1', 10);

    expect(opened).toMatchObject({ status: 'ready', sizeBytes: 3, chunks });
    if (opened.status === 'ready') await opened.close();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('the publish adapter', () => {
  it('maps the input field by field and the result back', async () => {
    const execute = vi.fn().mockResolvedValue({ status: 'published', commit: 'c2' });
    const adapter = new ProjectDefinitionsPublish({
      execute,
    } as unknown as PublishDefinitionsHandler);
    const content = new Uint8Array([1]);

    await expect(
      adapter.publish({
        baseCommit: 'c1',
        changes: [{ path: 'a', content, executable: true }],
        message: 'm',
        identity: { name: 'n', email: 'e' },
      }),
    ).resolves.toEqual({ status: 'published', commit: 'c2' });
    expect(execute).toHaveBeenCalledWith({
      baseCommit: 'c1',
      changes: [{ path: 'a', content, executable: true }],
      message: 'm',
      identity: { name: 'n', email: 'e' },
    });
  });

  it('maps a refusal', async () => {
    const execute = vi.fn().mockResolvedValue({ status: 'repository_moved' });
    const adapter = new ProjectDefinitionsPublish({
      execute,
    } as unknown as PublishDefinitionsHandler);

    await expect(
      adapter.publish({
        baseCommit: 'c1',
        changes: [],
        message: 'm',
        identity: { name: 'n', email: 'e' },
      }),
    ).resolves.toEqual({ status: 'repository_moved' });
  });
});

describe('the Project directory adapter', () => {
  it('maps a found Project with its agent and Workflow', async () => {
    const adapter = projectDirectory({
      defaultAgent: { status: 'found', kind: 'code', agent: 'a', workflow: 'w' },
    });

    await expect(adapter.defaultAgentFor('p')).resolves.toEqual({
      status: 'found',
      kind: 'code',
      agent: 'a',
      workflow: 'w',
    });
  });

  it('maps an unknown Project', async () => {
    const adapter = projectDirectory({ defaultAgent: { status: 'project_not_found' } });

    await expect(adapter.defaultAgentFor('p')).resolves.toEqual({ status: 'project_not_found' });
  });
});

describe('the repository remote of the Project repositories adapter', () => {
  it.each([
    [{ status: 'found', remoteUrl: 'ssh://h/r.git' }],
    [{ status: 'project_not_found' }],
    [{ status: 'no_repository' }],
  ])('maps %j', async (answer) => {
    await expect(projectRepositories({ remote: answer }).remoteFor('p')).resolves.toEqual(answer);
  });
});

describe('the API token lookup adapter', () => {
  it('answers the names the Project directory knows, and no entry for an unknown id', async () => {
    const names = new Map([['p1', 'Alpha']]);
    const lookup = new ProjectApiTokenLookup(
      new ProjectProjectDirectory(
        handler<GetProjectKindHandler>(null),
        handler<GetDefinitionsProjectIdHandler>(null),
        handler<GetProjectDefaultAgentHandler>(null),
        handler<GetRunMergeMethodHandler>(null),
        handler<GetProjectNamesHandler>(names),
      ),
    );

    const result = await lookup.namesOf(['p1', 'p2']);

    expect(result.get('p1')).toBe('Alpha');
    expect(result.has('p2')).toBe(false);
  });
});
