import type { RunOutput, RunUsageOutput } from '../../../platform/api';
import { aRun } from './fake-runs-api';

export type Phase = NonNullable<RunOutput['phases']>[number];
type Part = Phase['parts'][number];

const EXACT: RunUsageOutput = {
  inputTokens: 1_000,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  estimatedCostUsd: 0.1,
  complete: true,
  costComplete: true,
  pricesAsOf: '2026-12-01',
};

/** Figures of `cost` dollars, for a round, a part or a Phase. */
export const figures = (cost: number, patch: Partial<RunUsageOutput> = {}): RunUsageOutput => ({
  ...EXACT,
  inputTokens: Math.round(cost * 10_000),
  estimatedCostUsd: cost,
  ...patch,
});

export const agent = (name: string, provider: 'codex' | 'claude_code', model = 'default') => ({
  name,
  source: 'definitions' as const,
  commit: 'c'.repeat(40),
  provider,
  model,
  skills: [] as string[],
});

/** A Phase of a Workflow: `build` and `docs` work, `check` a review; every field set. */
export function aPhase(position: number, patch: Partial<Phase> = {}): Phase {
  const kind = position === 1 ? 'review' : 'work';
  return {
    position,
    itemId: ['build', 'check', 'docs'][position]!,
    kind,
    state: 'done',
    verdict: null,
    findings: [],
    summary: null,
    checkpointComment: null,
    rounds: [],
    agent:
      kind === 'review'
        ? agent('reviewer', 'claude_code', 'sonnet')
        : agent('builder', 'codex', 'gpt'),
    stepsUsed: 0,
    usage: null,
    parts: [],
    ...patch,
  };
}

/** One part of a Phase: `[round, firstStep, steps, cost]` for each round it took a Run step in. */
export function aPart(
  part: number,
  rounds: readonly (readonly [number, number, number, number])[],
  kind: Part['kind'] = part === 0 ? 'first' : 'follow_up',
): Part {
  return {
    part,
    kind,
    usage: figures(rounds.reduce((sum, round) => sum + round[3], 0)),
    rounds: rounds.map(([round, firstStep, steps, cost]) => ({
      round,
      firstStep,
      steps,
      usage: figures(cost),
    })),
  };
}

/** A running Workflow Run of `ship`: build, check (a review), a Checkpoint, then docs. */
export function aWorkflowRun(phases: Phase[], more: Partial<RunOutput> = {}): RunOutput {
  return aRun({
    state: 'running',
    workflowName: 'ship',
    sendBacks: { used: 0, limit: 2 },
    workflow: {
      name: 'ship',
      commit: 'c'.repeat(40),
      items: [
        { id: 'build', kind: 'work', agent: 'builder' },
        { id: 'check', kind: 'review', agent: 'reviewer' },
        { id: 'before-docs', kind: 'checkpoint', text: 'Read it before the docs.' },
        { id: 'docs', kind: 'work', agent: 'builder' },
      ].slice(0, phases.length === 2 ? 2 : 4) as never,
    },
    phases,
    usage: figures(1),
    ...more,
  });
}

type RunStep = NonNullable<RunOutput['runSteps']>[number];

/** A Run step of a Run started with an agent: Phase 0, part 0, round 1, `minutes` long. */
export function aRunStep(index: number, patch: Partial<RunStep> = {}, minutes = 2): RunStep {
  const startedAt = Date.parse('2026-12-02T10:00:00.000Z') + index * 10 * 60_000;
  return {
    index,
    phase: 0,
    part: 0,
    round: 1,
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date(startedAt + minutes * 60_000).toISOString(),
    durationMs: minutes * 60_000,
    outcome: 'done',
    usage: figures(0.1),
    ...patch,
  };
}
