import type { RunOutput } from '../../../../platform/api';
import { FINAL_STATES } from '../../components/run-states';
import { buildTimeline, type TimelineMark } from './run-timeline-model';

type PhaseState = NonNullable<RunOutput['phases']>[number]['state'];
type CheckpointState = Extract<TimelineMark, { kind: 'checkpoint' }>['state'];

export interface ProgressNode {
  key: string;
  kind: 'work' | 'review' | 'checkpoint';
  id: string;
  state: PhaseState | CheckpointState;
  current: boolean;
  /** The send-backs this review asked for in the Run's current part. */
  sentBack: number;
  /** The timeline item a choice of the node leads to; `null` while nothing happened there. */
  target: string | null;
}

/**
 * The Workflow's Phases and Checkpoints in its order, each with its state from the single-Run
 * answer. The current node is the Phase working, the Checkpoint waited at, or the next Phase.
 */
export function progressNodes(run: RunOutput): ProgressNode[] {
  const items = run.workflow?.items ?? [];
  const phases = run.phases ?? [];
  const timeline = buildTimeline(run);
  const final = FINAL_STATES.includes(run.state);

  const sentBacks = new Map<number, number>();
  let last: { position: number; part: number } | null = null;
  for (const item of timeline) {
    if (item.kind === 'entry') last = item;
    else if (item.kind === 'send_back' && last !== null && last.part === run.followUps) {
      sentBacks.set(last.position, (sentBacks.get(last.position) ?? 0) + 1);
    }
  }

  let phaseIndex = 0;
  const nodes = items.map((item): ProgressNode => {
    if (item.kind === 'checkpoint') {
      const mark = timeline.findLast(
        (other): other is Extract<TimelineMark, { kind: 'checkpoint' }> =>
          other.kind === 'checkpoint' && other.id === item.id,
      );
      return {
        key: item.id,
        kind: 'checkpoint',
        id: item.id,
        state: mark?.state ?? (final ? 'not_reached' : 'ahead'),
        current: mark?.state === 'waiting',
        sentBack: 0,
        target: mark?.key ?? null,
      };
    }
    const position = phaseIndex++;
    const phase = phases[position];
    const entry = timeline.findLast(
      (other) => other.kind === 'entry' && other.position === position && other.state !== 'pending',
    );
    return {
      key: item.id,
      kind: item.kind,
      id: item.id,
      state: phase?.state ?? 'pending',
      current: phase?.state === 'running',
      sentBack: sentBacks.get(position) ?? 0,
      target: entry?.key ?? null,
    };
  });
  // Between Phases (queued, or the Checkpoint was passed) the next Phase to start is current.
  if (!final && !nodes.some((node) => node.current)) {
    const next = nodes.find((node) => node.kind !== 'checkpoint' && node.state === 'pending');
    if (next) next.current = true;
  }
  return nodes;
}
