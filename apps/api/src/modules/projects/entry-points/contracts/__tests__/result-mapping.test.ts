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
import { ProjectDefinitionsFiles } from '../definitions-files.js';
import { ProjectRunPreviewSources } from '../run-preview-sources.js';

function handler<T>(answer: unknown): T {
  return { execute: vi.fn().mockResolvedValue(answer) } as unknown as T;
}

function definitionsFiles(answers: {
  tree?: unknown;
  files?: unknown;
  blobs?: unknown;
  blobIds?: unknown;
}) {
  return new ProjectDefinitionsFiles(
    handler<GetDefinitionsRepositoryStateHandler>(null),
    handler<ListDefinitionsTreeHandler>(answers.tree),
    handler<ReadDefinitionsFilesHandler>(answers.files),
    handler<ReadDefinitionsBlobsHandler>(answers.blobs),
    handler<ReadDefinitionsBlobIdsHandler>(answers.blobIds),
  );
}

function previewSources(answers: { status?: unknown; read?: unknown; archive?: unknown }) {
  return new ProjectRunPreviewSources(
    handler<GetPreviewSourceStatusHandler>(answers.status),
    handler<ReadIntegrationFileHandler>(answers.read),
    handler<OpenPreviewArchiveHandler>(answers.archive),
    handler<GetProjectNamesHandler>(new Map()),
  );
}

describe('the definitions files adapter maps each handler result', () => {
  it('maps a listed tree entry by entry', async () => {
    const adapter = definitionsFiles({
      tree: {
        status: 'listed',
        entries: [{ path: 'agents/a/run.sh', kind: 'file', size: 5, executable: true }],
        truncated: true,
      },
    });

    await expect(adapter.listTree('c1')).resolves.toEqual({
      status: 'listed',
      entries: [{ path: 'agents/a/run.sh', kind: 'file', size: 5, executable: true }],
      truncated: true,
    });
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

describe('the preview sources adapter maps each handler result', () => {
  it('maps the status, the integration file and a refused archive', async () => {
    const fetchedAt = new Date();

    await expect(
      previewSources({ status: { status: 'ready', commit: 'c1', fetchedAt } }).status('p'),
    ).resolves.toEqual({ status: 'ready', commit: 'c1', fetchedAt });
    await expect(
      previewSources({ status: { status: 'no_repository' } }).status('p'),
    ).resolves.toEqual({ status: 'no_repository' });
    await expect(
      previewSources({ read: { status: 'found', text: 'x', commit: 'c1' } }).readIntegrationFile(
        'p',
        'a',
      ),
    ).resolves.toEqual({ status: 'found', text: 'x', commit: 'c1' });
    await expect(
      previewSources({ archive: { status: 'too_large' } }).openArchive('p', 'c1', 1),
    ).resolves.toEqual({ status: 'too_large' });
  });

  it('closes a ready archive through the handler result', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const chunks = (async function* () {})();
    const opened = await previewSources({
      archive: { status: 'ready', sizeBytes: 3, chunks, close },
    }).openArchive('p', 'c1', 10);

    expect(opened).toMatchObject({ status: 'ready', sizeBytes: 3, chunks });
    if (opened.status === 'ready') await opened.close();
    expect(close).toHaveBeenCalledOnce();
  });
});
