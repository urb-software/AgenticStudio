import type { ProjectLookup } from '../entities/project-lookup.js';
import type { LookupHandOutRule } from '../value-objects/lookup-hand-out-rule.js';
import type { ProjectLookupKind } from '../value-objects/project-lookup-kind.js';

/** What a claimed Project lookup tells the worker. */
export interface ClaimedProjectLookup {
  id: string;
  kind: ProjectLookupKind;
  projectId: string;
  remoteUrl: string;
  search: string | null;
  number: number | null;
}

/** What a lookup asked: the same kind and search text or number, of the same remote. */
export interface ProjectLookupQuestion {
  projectId: string;
  /** The Project's remote the answer was read from: another remote is another question. */
  remoteUrl: string;
  kind: ProjectLookupKind;
  search?: string;
  number?: number;
}

export const PROJECT_LOOKUP_REPOSITORY = Symbol('PROJECT_LOOKUP_REPOSITORY');

/** `claim` is one atomic step under the claim lock, paired with {@link LookupHandOutRule}. */
export interface ProjectLookupRepository {
  add(lookup: ProjectLookup): Promise<void>;

  findById(id: string): Promise<ProjectLookup | null>;

  /** The latest request (by `requestedAt`, then id) of the question, open or ended; none: `null`. */
  findLatest(question: ProjectLookupQuestion): Promise<ProjectLookup | null>;

  /** The latest answered (done) request of the question, however old; none: `null`. */
  findLatestDone(question: ProjectLookupQuestion): Promise<ProjectLookup | null>;

  /**
   * Loads the lookup under a row lock, lets `work` change it, and saves it in one transaction, so
   * a claim between the read and the save is seen, not overwritten. `null` for an unknown id.
   */
  change<T>(id: string, work: (lookup: ProjectLookup) => Promise<T> | T): Promise<T | null>;

  /**
   * Oldest first, at most `limit`, first returning the claims older than the lease to the queue.
   * Lookups of `excludeProjectId` are never handed out.
   */
  claim(
    workerId: string,
    rule: LookupHandOutRule,
    limit: number,
    excludeProjectId?: string | null,
  ): Promise<ClaimedProjectLookup[]>;

  /** Returns how many were removed. */
  deleteFinishedBefore(before: Date): Promise<number>;
}
