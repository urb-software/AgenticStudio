import type { LookupStatus } from './lookup-status.js';

/** What the reuse decision needs to know about the latest lookup of a question. */
export interface ProjectLookupFacts {
  status: LookupStatus;
  requestedAt: Date;
  retryAt: Date | null;
  finishedAt: Date | null;
}
