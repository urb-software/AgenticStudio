import { LogMarkerBound } from '../../../domain/value-objects/log-marker-bound.js';
import { LogCap } from '../../../domain/value-objects/log-cap.js';
import type { RunEvent } from '../../../domain/value-objects/run-event.js';
import { LogAppendRule } from '../../../domain/value-objects/log-append-rule.js';
import type { StepMarker } from '../../../domain/value-objects/step-marker.js';
import type { RunLog } from '../run-log.js';
import type { InMemoryRunRepository } from '../../../domain/repositories/__tests__/in-memory-run-repository.js';

/**
 * In-memory adapter of {@link RunLog} for handler tests, with the database adapter's
 * rules: appends only for the holding worker of a `preparing` or `running` Run, stored seqs
 * ignored, the cap applied per Run.
 */
export class InMemoryRunLog implements RunLog {
  readonly events = new Map<string, RunEvent[]>();
  private readonly caps = new Map<string, { bytes: number; truncated: boolean }>();

  constructor(private readonly runs: InMemoryRunRepository) {}

  append(
    runId: string,
    workerId: string,
    events: readonly RunEvent[],
    maxBytes: number,
    stepBudget: number,
  ): Promise<number | null> {
    const run = this.runs.runs.find((candidate) => candidate.id === runId);
    if (!run || !LogAppendRule.for(workerId).allows(run)) {
      return Promise.resolve(null);
    }
    const stored = this.events.get(runId) ?? [];
    const seqs = new Set(stored.map((event) => event.seq));
    const markers = stored.filter((e) => e.kind === 'step_started' || e.kind === 'step_finished');
    const plan = LogCap.of(this.caps.get(runId) ?? { bytes: 0, truncated: false }).plan(
      events.filter((event) => !seqs.has(event.seq)),
      maxBytes,
      LogMarkerBound.of(stepBudget, markers),
    );
    this.caps.set(runId, plan.state);
    this.events.set(
      runId,
      [...stored, ...structuredClone(plan.store)].sort((a, b) => a.seq - b.seq),
    );
    return Promise.resolve(plan.store.length);
  }

  lastSeq(runId: string): Promise<number> {
    return Promise.resolve((this.events.get(runId) ?? []).at(-1)?.seq ?? 0);
  }

  listAfter(runId: string, after: number, limit: number, stepIndex?: number): Promise<RunEvent[]> {
    const events = (this.events.get(runId) ?? []).filter(
      (event) => event.seq > after && (stepIndex === undefined || event.stepIndex === stepIndex),
    );
    return Promise.resolve(structuredClone(events.slice(0, limit)));
  }

  listStepMarkers(runId: string): Promise<StepMarker[]> {
    const markers: StepMarker[] = [];
    for (const { kind, stepIndex, at } of this.events.get(runId) ?? []) {
      if (kind === 'step_started' || kind === 'step_finished')
        markers.push({ kind, stepIndex, at });
    }
    return Promise.resolve(markers);
  }
}
