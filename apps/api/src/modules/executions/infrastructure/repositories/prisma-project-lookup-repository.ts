import { Prisma } from '@agentic-studio/database';
import { Inject, Injectable } from '@nestjs/common';
import { DATABASE_CLIENT } from '../../../../platform/database/database.module.js';
import { ProjectLookup } from '../../domain/entities/project-lookup.js';
import type { ProjectLookupResultData } from '../../domain/entities/project-lookup-data.js';
import type {
  ClaimedProjectLookup,
  ProjectLookupQuestion,
  ProjectLookupRepository,
} from '../../domain/repositories/project-lookup-repository.js';
import { IssueDetails, type IssueDetailsData } from '../../domain/value-objects/issue-details.js';
import type { LookupHandOutRule } from '../../domain/value-objects/lookup-hand-out-rule.js';
import { LOOKUP_STATUSES, type LookupStatus } from '../../domain/value-objects/lookup-status.js';
import {
  PROJECT_LOOKUP_KINDS,
  type ProjectLookupKind,
} from '../../domain/value-objects/project-lookup-kind.js';
import { type Executor, inTransaction } from './executor.js';

type Row = {
  id: string;
  projectId: string;
  kind: string;
  remoteUrl: string;
  search: string | null;
  number: number | null;
  status: string;
  requestedAt: Date;
  claimedBy: string | null;
  claimedAt: Date | null;
  retryAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
  result: Prisma.JsonValue | null;
};

/** Claims skip rows another claim holds. */
@Injectable()
export class PrismaProjectLookupRepository implements ProjectLookupRepository {
  constructor(@Inject(DATABASE_CLIENT) private readonly db: Executor) {}

  async add(lookup: ProjectLookup): Promise<void> {
    await this.db.projectLookup.create({
      data: {
        id: lookup.id,
        projectId: lookup.projectId,
        kind: lookup.kind,
        remoteUrl: lookup.remoteUrl,
        search: lookup.search,
        number: lookup.number,
        status: lookup.status,
        requestedAt: lookup.requestedAt,
      },
    });
  }

  async findById(id: string): Promise<ProjectLookup | null> {
    const row = await this.db.projectLookup.findUnique({ where: { id } });
    return row === null ? null : toLookup(row);
  }

  async findLatest(question: ProjectLookupQuestion): Promise<ProjectLookup | null> {
    const row = await this.db.projectLookup.findFirst({
      where: asked(question),
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    });
    return row === null ? null : toLookup(row);
  }

  async findLatestDone(question: ProjectLookupQuestion): Promise<ProjectLookup | null> {
    const row = await this.db.projectLookup.findFirst({
      where: { ...asked(question), status: 'done', finishedAt: { not: null } },
      orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
    });
    return row === null ? null : toLookup(row);
  }

  async change<T>(id: string, work: (lookup: ProjectLookup) => Promise<T> | T): Promise<T | null> {
    return inTransaction(this.db, async (tx) => {
      await tx.$queryRaw`SELECT id FROM project_lookups WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.projectLookup.findUnique({ where: { id } });
      if (row === null) return null;
      const lookup = toLookup(row);
      const outcome = await work(lookup);
      await tx.projectLookup.update({
        where: { id },
        data: {
          status: lookup.status,
          claimedBy: lookup.claimedBy,
          claimedAt: lookup.claimedAt,
          retryAt: lookup.retryAt,
          finishedAt: lookup.finishedAt,
          error: lookup.error,
          result:
            lookup.result === null
              ? Prisma.DbNull
              : (lookup.result as unknown as Prisma.InputJsonValue),
        },
      });
      return outcome;
    });
  }

  async claim(
    workerId: string,
    rule: LookupHandOutRule,
    limit: number,
    excludeProjectId: string | null = null,
  ): Promise<ClaimedProjectLookup[]> {
    if (limit <= 0) return [];
    return inTransaction(this.db, async (tx) => {
      // A worker that never answered loses its claim: the lookup is handed out again.
      await tx.$executeRaw`
        UPDATE project_lookups SET status = 'requested', claimed_by = NULL, claimed_at = NULL
        WHERE status = 'claimed'
          AND claimed_at <= ${rule.now}::timestamptz - make_interval(secs => ${rule.leaseSeconds})`;
      const rows = await tx.$queryRaw<
        {
          id: string;
          kind: string;
          project_id: string;
          remote_url: string;
          search: string | null;
          number: number | null;
        }[]
      >`
        SELECT l.id, l.kind, l.project_id, l.remote_url, l.search, l.number
        FROM project_lookups l
        WHERE l.status = 'requested'
          AND (${excludeProjectId}::uuid IS NULL OR l.project_id <> ${excludeProjectId}::uuid)
          AND (l.retry_at IS NULL OR l.retry_at <= ${rule.now}::timestamptz)
        ORDER BY l.requested_at, l.id
        LIMIT ${limit}
        FOR UPDATE OF l SKIP LOCKED`;
      if (rows.length === 0) return [];
      await tx.projectLookup.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: { status: 'claimed', claimedBy: workerId, claimedAt: rule.now, retryAt: null },
      });
      return rows.map((row) => ({
        id: row.id,
        kind: kindOf(row.kind),
        projectId: row.project_id,
        remoteUrl: row.remote_url,
        search: row.search,
        number: row.number,
      }));
    });
  }

  async deleteFinishedBefore(before: Date): Promise<number> {
    const { count } = await this.db.projectLookup.deleteMany({
      where: { status: { in: ['done', 'failed'] }, finishedAt: { lt: before } },
    });
    return count;
  }
}

function asked(question: ProjectLookupQuestion): Prisma.ProjectLookupWhereInput {
  return {
    projectId: question.projectId,
    remoteUrl: question.remoteUrl,
    kind: question.kind,
    search: question.search ?? null,
    number: question.number ?? null,
  };
}

function kindOf(kind: string): ProjectLookupKind {
  if (!(PROJECT_LOOKUP_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`Unexpected project lookup kind in the database: ${kind}`);
  }
  return kind as ProjectLookupKind;
}

function toLookup(row: Row): ProjectLookup {
  if (!(LOOKUP_STATUSES as readonly string[]).includes(row.status)) {
    throw new Error(`Unexpected lookup status in the database: ${row.status}`);
  }
  return ProjectLookup.restore({
    id: row.id,
    projectId: row.projectId,
    kind: kindOf(row.kind),
    remoteUrl: row.remoteUrl,
    search: row.search,
    number: row.number,
    status: row.status as LookupStatus,
    requestedAt: row.requestedAt,
    claimedBy: row.claimedBy,
    claimedAt: row.claimedAt,
    retryAt: row.retryAt,
    finishedAt: row.finishedAt,
    error: row.error,
    result: resultOf(row.result),
  });
}

/** What a worker's answer came to, as stored; a value of another form is no result. */
function resultOf(value: Prisma.JsonValue | null): ProjectLookupResultData | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  if (value.kind === 'issue_list' && Array.isArray(value.issues)) {
    return value as unknown as ProjectLookupResultData;
  }
  if (value.kind === 'issue' && typeof value.issue === 'object' && value.issue !== null) {
    // An answer stored before comments were read has none.
    const issue = IssueDetails.restore(value.issue as unknown as IssueDetailsData).data;
    return { kind: 'issue', issue };
  }
  return null;
}
