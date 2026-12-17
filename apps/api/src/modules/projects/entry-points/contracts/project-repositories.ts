import { Injectable, Logger } from '@nestjs/common';
import type {
  IntegrationFetchResult,
  IntegrationFileResult,
  MergeDiffLimits,
  MergeDiffResult,
  PreviewArchiveResult,
  PreviewSourceStatus,
  ProjectRepositories,
  ProjectRepositoryRemote,
  RunBranchFetchResult,
  RunStartPoint,
} from '../../contracts/index.js';
import { FetchForReviewHandler } from '../../application/features/fetch-for-review/handler.js';
import { FetchRepositoryHandler } from '../../application/features/fetch-repository/handler.js';
import { GetPreviewSourceStatusHandler } from '../../application/features/get-preview-source-status/handler.js';
import { GetRepositoryRemoteHandler } from '../../application/features/get-repository-remote/handler.js';
import { GetReviewSupportHandler } from '../../application/features/get-review-support/handler.js';
import { GetRunStartPointHandler } from '../../application/features/get-run-start-point/handler.js';
import { MergeDiffHandler } from '../../application/features/merge-diff/handler.js';
import { OpenPreviewArchiveHandler } from '../../application/features/open-preview-archive/handler.js';
import { ReadIntegrationFileHandler } from '../../application/features/read-integration-file/handler.js';

/**
 * The driving adapter of {@link ProjectRepositories}: it maps each call to its own handler and
 * holds no rule. A refused Integration branch fetch is `not_started`.
 */
@Injectable()
export class ProjectProjectRepositories implements ProjectRepositories {
  private readonly logger = new Logger(ProjectProjectRepositories.name);

  constructor(
    private readonly startPoint: GetRunStartPointHandler,
    private readonly remote: GetRepositoryRemoteHandler,
    private readonly statusHandler: GetPreviewSourceStatusHandler,
    private readonly readHandler: ReadIntegrationFileHandler,
    private readonly archiveHandler: OpenPreviewArchiveHandler,
    private readonly fetchHandler: FetchRepositoryHandler,
    private readonly supportHandler: GetReviewSupportHandler,
    private readonly reviewHandler: FetchForReviewHandler,
    private readonly diffHandler: MergeDiffHandler,
  ) {}

  async startPointFor(projectId: string): Promise<RunStartPoint> {
    const result = await this.startPoint.execute({ projectId });
    if (result.status !== 'ready') return { status: result.status };
    return {
      status: 'ready',
      startCommit: result.startCommit,
      remoteUrl: result.remoteUrl,
      integrationBranch: result.integrationBranch,
    };
  }

  async remoteFor(projectId: string): Promise<ProjectRepositoryRemote> {
    const result = await this.remote.execute({ projectId });
    if (result.status === 'found') return { status: 'found', remoteUrl: result.remoteUrl };
    return { status: result.status };
  }

  async previewSourceStatus(projectId: string): Promise<PreviewSourceStatus> {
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

  async fetchIntegrationBranch(projectId: string): Promise<IntegrationFetchResult> {
    try {
      await this.fetchHandler.execute({ projectId });
      return { status: 'started' };
    } catch (error) {
      this.logger.warn(
        `The Integration branch of project ${projectId} was not fetched: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      return { status: 'not_started' };
    }
  }

  reviewSupported(): boolean {
    return this.supportHandler.execute({}).supported;
  }

  fetchForReview(
    projectId: string,
    runId: string,
    runBranch: string,
  ): Promise<RunBranchFetchResult> {
    return this.reviewHandler.execute({ projectId, runId, runBranch });
  }

  mergeDiff(
    projectId: string,
    runId: string,
    runCommit: string,
    integrationCommit: string,
    limits: MergeDiffLimits,
  ): Promise<MergeDiffResult> {
    return this.diffHandler.execute({ projectId, runId, runCommit, integrationCommit, limits });
  }
}
