import { ProjectLookup } from '../../entities/project-lookup.js';
import type { ProjectLookupData } from '../../entities/project-lookup-data.js';
import type { LookupHandOutRule } from '../../value-objects/lookup-hand-out-rule.js';
import type {
  ClaimedProjectLookup,
  ProjectLookupQuestion,
  ProjectLookupRepository,
} from '../project-lookup-repository.js';

/** The lookup's fields, as a plain record the fake keeps and a test can set up. */
export type FakeProjectLookup = { -readonly [K in keyof ProjectLookupData]: ProjectLookupData[K] };

const recordOf = (lookup: ProjectLookup): FakeProjectLookup => ({
  id: lookup.id,
  projectId: lookup.projectId,
  kind: lookup.kind,
  remoteUrl: lookup.remoteUrl,
  search: lookup.search,
  number: lookup.number,
  status: lookup.status,
  requestedAt: lookup.requestedAt,
  claimedBy: lookup.claimedBy,
  claimedAt: lookup.claimedAt,
  retryAt: lookup.retryAt,
  finishedAt: lookup.finishedAt,
  error: lookup.error,
  result: lookup.result,
});

const asks = (lookup: FakeProjectLookup, question: ProjectLookupQuestion): boolean =>
  lookup.projectId === question.projectId &&
  lookup.remoteUrl === question.remoteUrl &&
  lookup.kind === question.kind &&
  lookup.search === (question.search ?? null) &&
  lookup.number === (question.number ?? null);

/** In-memory {@link ProjectLookupRepository}; the hand-out follows the domain rule. */
export class InMemoryProjectLookupRepository implements ProjectLookupRepository {
  readonly lookups: FakeProjectLookup[] = [];

  add(lookup: ProjectLookup): Promise<void> {
    this.lookups.push(recordOf(lookup));
    return Promise.resolve();
  }

  findById(id: string): Promise<ProjectLookup | null> {
    const stored = this.lookups.find((candidate) => candidate.id === id);
    return Promise.resolve(stored ? ProjectLookup.restore({ ...stored }) : null);
  }

  findLatest(question: ProjectLookupQuestion): Promise<ProjectLookup | null> {
    const own = this.lookups.filter((lookup) => asks(lookup, question));
    const latest = own.reduce<FakeProjectLookup | undefined>(
      (best, lookup) =>
        best === undefined || lookup.requestedAt.getTime() >= best.requestedAt.getTime()
          ? lookup
          : best,
      undefined,
    );
    return Promise.resolve(latest ? ProjectLookup.restore({ ...latest }) : null);
  }

  findLatestDone(question: ProjectLookupQuestion): Promise<ProjectLookup | null> {
    const own = this.lookups.filter(
      (lookup) => asks(lookup, question) && lookup.status === 'done' && lookup.finishedAt !== null,
    );
    const latest = own.reduce<FakeProjectLookup | undefined>(
      (best, lookup) =>
        best === undefined || lookup.finishedAt!.getTime() >= best.finishedAt!.getTime()
          ? lookup
          : best,
      undefined,
    );
    return Promise.resolve(latest ? ProjectLookup.restore({ ...latest }) : null);
  }

  async change<T>(id: string, work: (lookup: ProjectLookup) => Promise<T> | T): Promise<T | null> {
    const lookup = await this.findById(id);
    if (lookup === null) return null;
    const result = await work(lookup);
    const stored = this.lookups.find((candidate) => candidate.id === id);
    if (stored) Object.assign(stored, recordOf(lookup));
    return result;
  }

  claim(
    workerId: string,
    rule: LookupHandOutRule,
    limit: number,
    excludeProjectId?: string | null,
  ): Promise<ClaimedProjectLookup[]> {
    for (const lookup of this.lookups) {
      if (rule.claimExpired(lookup)) {
        Object.assign(lookup, { status: 'requested', claimedBy: null, claimedAt: null });
      }
    }
    const eligible = this.lookups.filter((lookup) => lookup.projectId !== excludeProjectId);
    const claimed: ClaimedProjectLookup[] = [];
    for (const lookup of rule.nextProjectLookups(eligible, limit)) {
      Object.assign(lookup, {
        status: 'claimed',
        claimedBy: workerId,
        claimedAt: rule.now,
        retryAt: null,
      });
      claimed.push({
        id: lookup.id,
        kind: lookup.kind,
        projectId: lookup.projectId,
        remoteUrl: lookup.remoteUrl,
        search: lookup.search,
        number: lookup.number,
      });
    }
    return Promise.resolve(claimed);
  }

  deleteFinishedBefore(before: Date): Promise<number> {
    const kept = this.lookups.filter(
      (lookup) => !(lookup.finishedAt !== null && lookup.finishedAt < before),
    );
    const removed = this.lookups.length - kept.length;
    this.lookups.splice(0, this.lookups.length, ...kept);
    return Promise.resolve(removed);
  }
}
