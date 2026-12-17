import { vi } from 'vitest';
import type {
  ProjectRepositories,
  ProjectRepositoryRemote,
  RunStartPoint,
} from '../../../projects/contracts/index.js';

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

  remote: ProjectRepositoryRemote = {
    status: 'found',
    remoteUrl: 'https://github.com/acme/shop.git',
  };

  startPointFor: ProjectRepositories['startPointFor'] = () => Promise.resolve(this.point);

  remoteFor: ProjectRepositories['remoteFor'] = () => Promise.resolve(this.remote);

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

  // The methods a test sets when it needs them; the others throw.
  previewSourceStatus: ProjectRepositories['previewSourceStatus'] = notScripted;
  readIntegrationFile: ProjectRepositories['readIntegrationFile'] = notScripted;
  openArchive: ProjectRepositories['openArchive'] = notScripted;
  fetchIntegrationBranch: ProjectRepositories['fetchIntegrationBranch'] = notScripted;
}
