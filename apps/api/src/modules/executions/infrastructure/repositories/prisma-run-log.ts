import { Prisma } from '@agentic-studio/database';
import { Inject, Injectable } from '@nestjs/common';
import { DATABASE_CLIENT } from '../../../../platform/database/database.module.js';
import { type Executor, inTransaction } from './executor.js';
import { type RunEvent } from '../../domain/value-objects/run-event.js';
import { RUN_EVENT_KINDS, type RunEventKind } from '../../domain/value-objects/run-event-kind.js';
import { LogMarkerBound } from '../../domain/value-objects/log-marker-bound.js';
import { LogCap } from '../../domain/value-objects/log-cap.js';
import { LogAppendRule } from '../../domain/value-objects/log-append-rule.js';
import type { RunLog } from '../../application/ports/run-log.js';
import type { StepMarker } from '../../domain/value-objects/step-marker.js';

const MARKER_KINDS = ['step_started', 'step_finished'] as const;

const EVENT_FIELDS = {
  seq: true,
  at: true,
  stepIndex: true,
  kind: true,
  text: true,
  truncated: true,
} as const;

/**
 * An append locks the Run row, so the holder check, the duplicate filter and the cap accounting
 * see one consistent state, also against concurrent appends.
 */
@Injectable()
export class PrismaRunLog implements RunLog {
  constructor(@Inject(DATABASE_CLIENT) private readonly db: Executor) {}

  async append(
    runId: string,
    workerId: string,
    events: readonly RunEvent[],
    maxBytes: number,
    stepBudget: number,
  ): Promise<number | null> {
    return inTransaction(this.db, async (tx) => {
      const [run] = await tx.$queryRaw<{ log_bytes: number; log_truncated: boolean }[]>`
        SELECT log_bytes, log_truncated FROM runs
        WHERE id = ${runId}::uuid AND state IN (${Prisma.join([...LogAppendRule.STATES])})
          AND claimed_by = ${workerId}::uuid
        FOR UPDATE`;
      if (!run) return null;
      const stored = await tx.runEvent.findMany({
        where: { runId, seq: { in: events.map((event) => event.seq) } },
        select: { seq: true },
      });
      const known = new Set(stored.map((event) => event.seq));
      const cap = LogCap.of({ bytes: run.log_bytes, truncated: run.log_truncated });
      const fresh = events.filter((event) => !known.has(event.seq));
      let plan = cap.plan(fresh, maxBytes, LogMarkerBound.of(stepBudget, []));
      if (
        plan.state.truncated &&
        fresh.some((event) => (MARKER_KINDS as readonly string[]).includes(event.kind))
      ) {
        // Past the cap a marker is stored once per kind and step: read which ones are.
        const storedMarkers = await tx.runEvent.findMany({
          where: { runId, kind: { in: [...MARKER_KINDS] } },
          select: { kind: true, stepIndex: true },
        });
        plan = cap.plan(fresh, maxBytes, LogMarkerBound.of(stepBudget, storedMarkers));
      }
      if (plan.store.length === 0) return 0;
      await tx.runEvent.createMany({
        data: plan.store.map((event) => ({ runId, ...event })),
      });
      await tx.run.update({
        where: { id: runId },
        data: { logBytes: plan.state.bytes, logTruncated: plan.state.truncated },
      });
      return plan.store.length;
    });
  }

  async lastSeq(runId: string): Promise<number> {
    const { _max } = await this.db.runEvent.aggregate({ where: { runId }, _max: { seq: true } });
    return _max.seq ?? 0;
  }

  async listStepMarkers(runId: string, limit: number): Promise<StepMarker[]> {
    const rows = await this.db.runEvent.findMany({
      where: { runId, kind: { in: [...MARKER_KINDS] } },
      orderBy: { seq: 'desc' },
      take: limit,
      select: { stepIndex: true, kind: true, at: true },
    });
    return rows.reverse().map((row) => ({
      stepIndex: row.stepIndex,
      kind: row.kind === 'step_started' ? 'step_started' : 'step_finished',
      at: row.at,
    }));
  }

  async listAfter(
    runId: string,
    after: number,
    limit: number,
    stepIndex?: number,
  ): Promise<RunEvent[]> {
    const rows = await this.db.runEvent.findMany({
      where: { runId, seq: { gt: after }, ...(stepIndex === undefined ? {} : { stepIndex }) },
      orderBy: { seq: 'asc' },
      take: limit,
      select: EVENT_FIELDS,
    });
    return rows.map((row) => {
      if (!(RUN_EVENT_KINDS as readonly string[]).includes(row.kind)) {
        throw new Error(`Unexpected run event kind in the database: ${row.kind}`);
      }
      return { ...row, kind: row.kind as RunEventKind };
    });
  }
}
