import { Injectable } from '@nestjs/common';
import type {
  DefinitionsBlobIdsResult,
  DefinitionsBlobRead,
  DefinitionsBlobsResult,
  DefinitionsFileRead,
  DefinitionsFiles,
  DefinitionsFilesResult,
  DefinitionsSnapshot,
  DefinitionsTreeResult,
} from '../../contracts/index.js';
import { GetDefinitionsRepositoryStateHandler } from '../../application/features/get-definitions-repository-state/handler.js';
import { ListDefinitionsTreeHandler } from '../../application/features/list-definitions-tree/handler.js';
import { ReadDefinitionsBlobIdsHandler } from '../../application/features/read-definitions-blob-ids/handler.js';
import { ReadDefinitionsBlobsHandler } from '../../application/features/read-definitions-blobs/handler.js';
import { ReadDefinitionsFilesHandler } from '../../application/features/read-definitions-files/handler.js';

/**
 * The driving adapter of {@link DefinitionsFiles}: it maps the call to the handlers and holds no
 * rule.
 */
@Injectable()
export class ProjectDefinitionsFiles implements DefinitionsFiles {
  constructor(
    private readonly stateHandler: GetDefinitionsRepositoryStateHandler,
    private readonly treeHandler: ListDefinitionsTreeHandler,
    private readonly readHandler: ReadDefinitionsFilesHandler,
    private readonly blobsHandler: ReadDefinitionsBlobsHandler,
    private readonly blobIdsHandler: ReadDefinitionsBlobIdsHandler,
  ) {}

  async snapshot(): Promise<DefinitionsSnapshot | null> {
    const current = await this.stateHandler.execute();
    if (!current?.repository) return null;
    return { state: current.repository.state, commit: current.repository.headSha };
  }

  async listTree(
    commit: string,
    options?: { whole?: boolean; directory?: 'agents' | 'skills' | 'workflows' },
  ): Promise<DefinitionsTreeResult> {
    const result = await this.treeHandler.execute({
      commit,
      whole: options?.whole,
      directory: options?.directory,
    });
    if (result.status !== 'listed') return { status: result.status };
    return {
      status: 'listed',
      entries: result.entries.map(({ path, kind, size, executable }) => ({
        path,
        kind,
        size,
        ...(executable === undefined ? {} : { executable }),
      })),
      truncated: result.truncated,
    };
  }

  async readFiles(
    commit: string,
    paths: readonly string[],
    maxBytes: number,
  ): Promise<DefinitionsFilesResult> {
    const result = await this.readHandler.execute({ commit, paths, maxBytes });
    if (result.status !== 'read') return { status: result.status };
    return {
      status: 'read',
      files: result.files.map((file): DefinitionsFileRead => {
        if (file.status === 'found') {
          return {
            path: file.path,
            status: 'found',
            text: file.text,
            size: file.size,
            binary: file.binary,
          };
        }
        if (file.status === 'too_large') {
          return { path: file.path, status: 'too_large', size: file.size };
        }
        return { path: file.path, status: 'missing', size: 0 };
      }),
    };
  }

  async readBlobs(
    commit: string,
    paths: readonly string[],
    maxBytes: number,
  ): Promise<DefinitionsBlobsResult> {
    const result = await this.blobsHandler.execute({ commit, paths, maxBytes });
    if (result.status !== 'read') return { status: result.status };
    return {
      status: 'read',
      files: result.files.map((file): DefinitionsBlobRead => {
        if (file.status === 'found') {
          return { path: file.path, status: 'found', bytes: file.bytes };
        }
        return { path: file.path, status: file.status };
      }),
    };
  }

  async blobIds(commit: string, paths: readonly string[]): Promise<DefinitionsBlobIdsResult> {
    const result = await this.blobIdsHandler.execute({ commit, paths });
    if (result.status !== 'read') return { status: result.status };
    return {
      status: 'read',
      blobs: result.blobs.map(({ path, blob, executable }) => ({ path, blob, executable })),
    };
  }
}
