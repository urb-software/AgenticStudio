import { Injectable } from '@nestjs/common';
import type {
  IntegrationFileResult,
  PreviewArchiveResult,
  PreviewSourceStatus,
  RunPreviewSources,
} from '../../contracts/index.js';
import { GetPreviewSourceStatusHandler } from '../../application/features/get-preview-source-status/handler.js';
import { GetProjectNamesHandler } from '../../application/features/get-project-names/handler.js';
import { OpenPreviewArchiveHandler } from '../../application/features/open-preview-archive/handler.js';
import { ReadIntegrationFileHandler } from '../../application/features/read-integration-file/handler.js';

/**
 * The driving adapter for another module's call through `contracts/`: it maps the call to the
 * handlers and holds no rule.
 */
@Injectable()
export class ProjectRunPreviewSources implements RunPreviewSources {
  constructor(
    private readonly statusHandler: GetPreviewSourceStatusHandler,
    private readonly readHandler: ReadIntegrationFileHandler,
    private readonly archiveHandler: OpenPreviewArchiveHandler,
    private readonly namesHandler: GetProjectNamesHandler,
  ) {}

  async status(projectId: string): Promise<PreviewSourceStatus> {
    const result = await this.statusHandler.execute({ projectId });
    if (result.status !== 'ready') return { status: result.status };
    return { status: 'ready', commit: result.commit, fetchedAt: result.fetchedAt };
  }

  async readIntegrationFile(projectId: string, path: string): Promise<IntegrationFileResult> {
    const result = await this.readHandler.execute({ projectId, path });
    if (result.status === 'found') {
      return { status: 'found', text: result.text, commit: result.commit };
    }
    return { status: result.status };
  }

  async openArchive(
    projectId: string,
    commit: string,
    maxBytes: number,
  ): Promise<PreviewArchiveResult> {
    const result = await this.archiveHandler.execute({ projectId, commit, maxBytes });
    if (result.status !== 'ready') return { status: result.status };
    return {
      status: 'ready',
      sizeBytes: result.sizeBytes,
      chunks: result.chunks,
      close: () => result.close(),
    };
  }

  projectNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return this.namesHandler.execute({ ids });
  }
}
