import type { ProjectLookupData, ProjectLookupResultData } from './project-lookup-data.js';
import type { LookupAnswerOutcome } from '../value-objects/lookup-answer-outcome.js';
import type { LookupStatus } from '../value-objects/lookup-status.js';
import type { ProjectLookupKind } from '../value-objects/project-lookup-kind.js';
import type { ProjectLookupRequest } from '../value-objects/project-lookup-request.js';

/**
 * One question of Studio's about a Project's own repository (its Issues) that only an agent worker
 * can answer. Handing out requests is an atomic step of the store, not a method.
 */
export class ProjectLookup {
  declare readonly id: string;
  declare readonly projectId: string;
  declare readonly kind: ProjectLookupKind;
  declare readonly remoteUrl: string;
  declare readonly search: string | null;
  declare readonly number: number | null;
  declare readonly status: LookupStatus;
  declare readonly requestedAt: Date;
  declare readonly claimedBy: string | null;
  declare readonly claimedAt: Date | null;
  declare readonly retryAt: Date | null;
  declare readonly finishedAt: Date | null;
  declare readonly error: string | null;
  declare readonly result: ProjectLookupResultData | null;

  private constructor(data: ProjectLookupData) {
    if ((data.kind === 'issue') !== (data.number !== null)) {
      throw new TypeError('An issue lookup names a number, and no other lookup does.');
    }
    if (data.kind === 'issue' && data.search !== null) {
      throw new TypeError('An issue lookup has no search text.');
    }
    Object.assign(this, data);
  }

  /** A new request, waiting for a worker. */
  static request(input: ProjectLookupRequest): ProjectLookup {
    return new ProjectLookup({
      id: input.id,
      projectId: input.projectId,
      kind: input.kind,
      remoteUrl: input.remoteUrl,
      search: input.search ?? null,
      number: input.number ?? null,
      status: 'requested',
      requestedAt: input.now,
      claimedBy: null,
      claimedAt: null,
      retryAt: null,
      finishedAt: null,
      error: null,
      result: null,
    });
  }

  /** A lookup as storage holds it. */
  static restore(data: ProjectLookupData): ProjectLookup {
    return new ProjectLookup(data);
  }

  get isOpen(): boolean {
    return this.status === 'requested' || this.status === 'claimed';
  }

  /** Whether it ended (done or failed) no longer than `seconds` before `now`. */
  endedWithin(seconds: number, now: Date): boolean {
    return this.finishedAt !== null && now.getTime() - this.finishedAt.getTime() <= seconds * 1000;
  }

  /** `not_held` when another worker holds it or nobody does; `duplicate` when it is done already. */
  complete(workerId: string, result: ProjectLookupResultData, now: Date): LookupAnswerOutcome {
    if (this.claimedBy !== workerId) return 'not_held';
    if (this.status === 'done') return 'duplicate';
    if (this.status !== 'claimed') return 'not_held';
    this.change({ status: 'done', finishedAt: now, result, error: null, retryAt: null });
    return 'stored';
  }

  /**
   * With `retryInSeconds` (a rate limit) the lookup goes back in the queue, keeping `error`
   * (already redacted). `duplicate` for a re-sent answer, `not_held` when it is not being answered.
   */
  fail(
    workerId: string,
    error: string,
    retryInSeconds: number | null,
    now: Date,
  ): LookupAnswerOutcome {
    // A re-sent rate-limit answer (the lookup waits for its retry with this very error).
    if (this.status === 'requested' && this.retryAt !== null && this.error === error) {
      return 'duplicate';
    }
    if (this.claimedBy !== workerId) return 'not_held';
    if (this.status === 'failed') return 'duplicate';
    if (this.status !== 'claimed') return 'not_held';
    if (retryInSeconds === null) {
      this.change({ status: 'failed', finishedAt: now, error });
    } else {
      this.change({
        status: 'requested',
        claimedBy: null,
        claimedAt: null,
        retryAt: new Date(now.getTime() + retryInSeconds * 1000),
        error,
      });
    }
    return 'stored';
  }

  private change(patch: Partial<ProjectLookupData>): void {
    Object.assign(this, patch);
  }
}
