import { vi } from 'vitest';
import type {
  IntegrationFileResult,
  PreviewArchiveResult,
  PreviewSourceStatus,
  ProjectRepositories,
} from '../../../../projects/contracts/index.js';

/** A Compose file the validation accepts, with one published port it removes. */
export const COMPOSE_TEXT = [
  'services:',
  '  web:',
  '    image: nginx:1.27',
  '    ports:',
  '      - "8080:80"',
  '',
].join('\n');

function notScripted(): never {
  throw new Error('Not scripted: no Preview feature calls it.');
}

export const COMMIT = 'c'.repeat(40);

/**
 * A scripted {@link ProjectRepositories}: a ready Repository holding {@link COMPOSE_TEXT} unless a
 * test sets another answer.
 */
export class FakeProjectRepositories implements ProjectRepositories {
  statusAnswer: PreviewSourceStatus = { status: 'ready', commit: COMMIT, fetchedAt: null };
  archiveAnswer: PreviewArchiveResult = { status: 'commit_missing' };
  fileAnswer: IntegrationFileResult = { status: 'found', text: COMPOSE_TEXT, commit: COMMIT };

  previewSourceStatus = vi.fn<ProjectRepositories['previewSourceStatus']>(() =>
    Promise.resolve(this.statusAnswer),
  );

  readIntegrationFile = vi.fn<ProjectRepositories['readIntegrationFile']>(() =>
    Promise.resolve(this.fileAnswer),
  );

  openArchive = vi.fn<ProjectRepositories['openArchive']>(() =>
    Promise.resolve(this.archiveAnswer),
  );

  /** The names of the projects the fake directory knows, by id. */
  names = new Map<string, string>();

  // The methods the Preview features never call.
  startPointFor = notScripted;
  remoteFor = notScripted;
  fetchIntegrationBranch = notScripted;
  reviewSupported = notScripted;
  fetchForReview = notScripted;
  mergeDiff = notScripted;
}
