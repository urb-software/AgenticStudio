import { vi } from 'vitest';
import type { ProjectRepositories, RunStartPoint } from '../../../projects/contracts/index.js';

function notScripted(): never {
  throw new Error('Not scripted: no review feature calls it.');
}

/**
 * A scripted {@link ProjectRepositories}: every project's Repository is ready, and a review
 * fetches and computes, unless a test overrides it.
 */
export class FakeProjectRepositories implements ProjectRepositories {
  platformSupported = true;

  point: RunStartPoint = {
    status: 'ready',
    startCommit: 'a'.repeat(40),
    remoteUrl: 'https://github.com/acme/shop.git',
    integrationBranch: 'dev',
  };

  reviewSupported(): boolean {
    return this.platformSupported;
  }

  startPointFor(): Promise<RunStartPoint> {
    return Promise.resolve(this.point);
  }

  fetchForReview = vi.fn<ProjectRepositories['fetchForReview']>(() =>
    Promise.resolve({
      status: 'ready' as const,
      runCommit: 'b'.repeat(40),
      integrationCommit: 'a'.repeat(40),
    }),
  );

  mergeDiff = vi.fn<ProjectRepositories['mergeDiff']>(() =>
    Promise.resolve({
      status: 'computed' as const,
      files: [{ path: 'src/a.txt', status: 'added' as const, patch: '+a\n', cut: false }],
      truncated: false,
    }),
  );

  // The methods the merge review never calls.
  remoteFor = notScripted;
  previewSourceStatus = notScripted;
  readIntegrationFile = notScripted;
  openArchive = notScripted;
  fetchIntegrationBranch = notScripted;
}
