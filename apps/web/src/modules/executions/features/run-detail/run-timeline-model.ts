import type { RunMessageOutput, RunOutput, RunUsageOutput } from '../../../../platform/api';
import { FINAL_STATES } from '../../components/run-states';

type Phase = NonNullable<RunOutput['phases']>[number];
type Finding = Phase['findings'][number];

/** One execution of a Phase in one round of one part of the Run. */
export interface TimelineEntry {
  kind: 'entry';
  key: string;
  position: number;
  phase: Phase;
  part: number;
  round: number;
  state: Phase['state'];
  verdict: Phase['verdict'];
  /** What the Phase reported in the round; `null` when it reported none. */
  summary: string | null;
  findings: readonly Finding[];
  /** False when the answer no longer holds the report (an earlier part, or beyond the kept rounds). */
  reportKept: boolean;
  usage: RunUsageOutput | null;
  /** The Run-wide number of the entry's first Run step; `null` when none is stored yet. */
  firstStep: number | null;
  /** The Run steps the entry took; `null` when the answer does not say. */
  steps: number | null;
}

export type TimelineMark =
  | { kind: 'send_back'; key: string; number: number; limit: number | null }
  | {
      kind: 'checkpoint';
      key: string;
      id: string;
      text: string;
      state: 'waiting' | 'passed' | 'ahead' | 'not_reached';
      comment: string | null;
    }
  | {
      kind: 'follow_up';
      key: string;
      number: number;
      text: string | null;
      bringUp: boolean;
      findingsHanded: number | null;
      /** Where a prepared Follow-up came from, in words; `null` when the operator wrote it. */
      prepared: string | null;
      /** The commit a bring up to date merged; `null` when none. */
      mergedCommit: string | null;
      at: string | null;
    }
  | {
      kind: 'question';
      key: string;
      text: string;
      options: readonly string[] | null;
      recommendation: string | null;
      at: string;
    }
  | { kind: 'answer'; key: string; text: string; at: string }
  | {
      kind: 'resumed';
      key: string;
      text: string;
      /** The Run step that went on where it stopped; `null` when it is not in the answer. */
      step: number | null;
      at: string;
    }
  | {
      kind: 'part_end';
      key: string;
      /** 0 for the first part, n for Follow-up n. */
      part: number;
      end: NonNullable<RunMessageOutput['end']>;
      text: string;
      at: string;
    };

/** "3 comments by octocat and stranger": how many Review comments a Follow-up came from, and whose. */
export function reviewCommentsWords(message: RunMessageOutput): string {
  const count = message.sourceCount ?? 0;
  const authors = message.sourceAuthors ?? [];
  const by =
    authors.length <= 1
      ? (authors[0] ?? 'unknown')
      : `${authors.slice(0, -1).join(', ')} and ${authors.at(-1)}`;
  return `${count} ${count === 1 ? 'comment' : 'comments'} by ${by}`;
}

/** Where a prepared Follow-up came from, e.g. "Review comments (3 comments by octocat)". */
export function followUpSource(message: RunMessageOutput): string | null {
  if (message.source === 'pull_request_checks') return 'Pull request checks';
  if (message.source !== 'review_comments') return null;
  return `Review comments (${reviewCommentsWords(message)})`;
}

export type TimelineItem = TimelineEntry | TimelineMark;

/** A Phase's entries, unordered: what the answer holds of each of its rounds in each part. */
function entriesOf(run: RunOutput, phase: Phase): TimelineEntry[] {
  const current = run.followUps;
  const stored = new Map<string, Phase['parts'][number]['rounds'][number]>();
  for (const part of phase.parts) {
    for (const round of part.rounds) stored.set(`${part.part}/${round.round}`, round);
  }
  const make = (
    part: number,
    round: number,
    own: Pick<TimelineEntry, 'state' | 'verdict' | 'summary' | 'findings' | 'reportKept'> & {
      usage?: RunUsageOutput | null;
    },
  ): TimelineEntry => {
    const found = stored.get(`${part}/${round}`);
    return {
      kind: 'entry',
      key: `${part}/${phase.position}/${round}`,
      position: phase.position,
      phase,
      part,
      round,
      ...own,
      usage: found?.usage ?? own.usage ?? null,
      firstStep: found?.firstStep ?? null,
      steps: found?.steps ?? null,
    };
  };

  const entries: TimelineEntry[] = [];
  const answered = phase.rounds;
  const last = answered.at(-1);
  const underWay = phase.summary === null && phase.verdict === null;
  const lastHasResult = last !== undefined && (last.summary !== null || last.verdict !== null);
  // A round that has no result yet is listed by the answer once it has a stored Run step.
  answered.forEach((round, index) => {
    const isLast = index === answered.length - 1;
    entries.push(
      make(current, round.round, {
        state: isLast && !(underWay && lastHasResult) ? phase.state : 'done',
        verdict: round.verdict,
        summary: round.summary,
        findings: round.findings,
        reportKept: true,
        usage: round.usage,
      }),
    );
  });
  const needsNext = answered.length === 0 || (underWay && lastHasResult);
  if (needsNext) {
    const next = (last?.round ?? 0) + 1;
    entries.push(
      make(current, next, {
        state: phase.state,
        verdict: phase.verdict,
        summary: phase.summary,
        findings: phase.findings,
        reportKept: true,
      }),
    );
  }
  const listed = new Set(entries.filter((entry) => entry.part === current).map((e) => e.round));
  for (const part of phase.parts) {
    for (const round of part.rounds) {
      if (part.part === current && listed.has(round.round)) continue;
      entries.push(
        make(part.part, round.round, {
          state: 'done',
          verdict: null,
          summary: null,
          findings: [],
          reportKept: false,
        }),
      );
    }
  }
  return entries;
}

/** The groups an entry sorts in, in this order: see {@link orderOf}. */
const GROUP = { legacy: 0, stored: 1, current: 2, pending: 3 } as const;

function groupOf(entry: TimelineEntry): number {
  if (entry.firstStep !== null) return GROUP.stored;
  if (entry.state === 'pending') return GROUP.pending;
  return entry.state === 'done' ? GROUP.legacy : GROUP.current;
}

/**
 * Entries in time order: by first Run step. A running or failed one with none stored follows them,
 * pending ones come last; one stored before parts and rounds were recorded sorts first.
 */
function orderOf(entries: readonly TimelineEntry[]): TimelineEntry[] {
  return [...entries].sort((a, b) => {
    const group = groupOf(a) - groupOf(b);
    if (group !== 0) return group;
    if (groupOf(a) === GROUP.stored) return a.firstStep! - b.firstStep!;
    if (groupOf(a) === GROUP.legacy)
      return a.part - b.part || a.round - b.round || a.position - b.position;
    return a.position - b.position || a.part - b.part || a.round - b.round;
  });
}

/** The Checkpoints the Workflow draws between the Phase before and the Phase at `position`. */
function checkpointsBefore(run: RunOutput, position: number) {
  const items = run.workflow?.items ?? [];
  const phases = run.phases ?? [];
  const itemAt = items.findIndex((item) => item.id === phases[position]?.itemId);
  const previous =
    position > 0 ? items.findIndex((item) => item.id === phases[position - 1]?.itemId) : -1;
  return items
    .slice(previous + 1, itemAt)
    .flatMap((item) =>
      item.kind === 'checkpoint' ? [{ id: item.id, text: item.text ?? '' }] : [],
    );
}

/**
 * A Workflow Run as one timeline: the Phases' executions in the order they ran, with the marks of
 * a send-back, a Checkpoint and a Follow-up between them. Everything is read from the single-Run
 * answer; a datum it does not carry is left out, never made up.
 */
export function buildTimeline(run: RunOutput): TimelineItem[] {
  const phases = run.phases ?? [];
  // A Run that kept no usage has no part or round numbers: one entry per Phase, in its order.
  const tracked = run.usage !== null;
  const ordered = tracked
    ? orderOf(phases.flatMap((phase) => entriesOf(run, phase)))
    : phases.map((phase) => entriesOf(run, phase).sort((a, b) => b.round - a.round)[0]!);
  const followUps = (run.messages ?? []).filter((message) => message.kind === 'follow_up');
  const items: TimelineItem[] = [];
  const partsSeen = new Set<number>();
  const checkpointsSeen = new Set<string>();
  const sentBacks = new Map<number, number>();
  const final = FINAL_STATES.includes(run.state);

  for (const entry of ordered) {
    if (tracked && entry.part >= 1 && !partsSeen.has(entry.part)) {
      const message = followUps[entry.part - 1];
      items.push({
        kind: 'follow_up',
        key: `follow-up-${entry.part}`,
        number: entry.part,
        text: message?.text ?? null,
        bringUp: message?.source === 'bring_up_to_date',
        findingsHanded: message?.findingsHanded ?? null,
        prepared: message === undefined ? null : followUpSource(message),
        mergedCommit: message?.mergedCommit ?? null,
        at: null,
      });
    }
    partsSeen.add(entry.part);

    const firstOfPhase = `${entry.part}/${entry.position}`;
    if (!checkpointsSeen.has(firstOfPhase)) {
      checkpointsSeen.add(firstOfPhase);
      const checkpoints = checkpointsBefore(run, entry.position);
      checkpoints.forEach((checkpoint, index) => {
        const waiting =
          run.state === 'waiting_for_operator' &&
          run.waiting?.checkpoint?.id === checkpoint.id &&
          entry.part === run.followUps &&
          entry.state === 'pending';
        const started = entry.state !== 'pending';
        const comment =
          started && entry.part === run.followUps && index === checkpoints.length - 1
            ? entry.phase.checkpointComment
            : null;
        items.push({
          kind: 'checkpoint',
          key: `checkpoint-${entry.part}-${checkpoint.id}`,
          id: checkpoint.id,
          text: checkpoint.text,
          state: waiting ? 'waiting' : started ? 'passed' : final ? 'not_reached' : 'ahead',
          comment: comment === '' ? null : comment,
        });
      });
    }

    items.push(entry);

    // A review runs again only after it sent work back; an earlier part keeps no Verdict.
    const sentBack =
      entry.phase.kind === 'review' &&
      (entry.verdict === 'changes_requested' || !entry.reportKept) &&
      ordered.some(
        (other) =>
          other.position === entry.position &&
          other.part === entry.part &&
          other.round === entry.round + 1,
      );
    if (sentBack) {
      const number = (sentBacks.get(entry.part) ?? 0) + 1;
      sentBacks.set(entry.part, number);
      items.push({
        kind: 'send_back',
        key: `send-back-${entry.part}-${number}`,
        number,
        limit: run.sendBacks?.limit ?? null,
      });
    }
  }
  if (!tracked) {
    followUps.forEach((message, index) => {
      items.push({
        kind: 'follow_up',
        key: `follow-up-${index + 1}`,
        number: index + 1,
        text: message.text,
        bringUp: message.source === 'bring_up_to_date',
        findingsHanded: message.findingsHanded ?? null,
        prepared: followUpSource(message),
        mergedCommit: message.mergedCommit ?? null,
        at: null,
      });
    });
  }
  return items;
}

/** The entry that opens by default: the last review, when it did not pass. */
export function entryOpenedByDefault(
  items: readonly TimelineItem[],
  run: RunOutput,
): string | null {
  if (!run.reviewNotPassed) return null;
  const reviews = items.filter(
    (item): item is TimelineEntry =>
      item.kind === 'entry' && item.phase.kind === 'review' && item.verdict === 'changes_requested',
  );
  return reviews.at(-1)?.key ?? null;
}
