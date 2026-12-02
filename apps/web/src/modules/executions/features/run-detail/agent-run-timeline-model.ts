import type { RunMessageOutput, RunOutput } from '../../../../platform/api';
import { waitedAfter, type RunStepFacts } from '../../components/run-steps-model';
import { followUpSource, type TimelineMark } from './run-timeline-model';

/** One Run step of a Run started with an agent. */
export interface StepItem {
  kind: 'step';
  key: string;
  step: RunStepFacts;
  /** 0 for the first part of the Run, n for Follow-up n. */
  part: number;
  /** Milliseconds the Run waited for the operator after this step asked; `null` if not known. */
  waited: number | null;
}

export type AgentTimelineItem = StepItem | TimelineMark;

/**
 * The part a step belongs to: its own; else the Run's current part when the step is one of the
 * steps taken in it (the Run counts them); else the part of the step before it.
 */
function partsOf(run: RunOutput, steps: readonly RunStepFacts[]): number[] {
  const firstOfCurrent = run.steps.used - run.steps.usedInPart;
  let carried = 0;
  return steps.map((step) => {
    const inCurrent = run.followUps > 0 && step.index > firstOfCurrent;
    carried = step.part ?? (inCurrent ? run.followUps : carried);
    return carried;
  });
}

/**
 * A Run started with an agent as one timeline: its Run steps with the conversation placed between
 * them by its own order (the rule is in frontend.md). What finds no place goes last, never dropped.
 */
export function buildAgentTimeline(run: RunOutput): AgentTimelineItem[] {
  const steps = [...(run.runSteps ?? [])].sort((a, b) => a.index - b.index);
  const parts = partsOf(run, steps);
  const messages = (run.messages ?? []).filter((message) => message.kind !== 'task');
  const asked = steps.flatMap((step, i) => (step.outcome === 'question' ? [i] : []));
  const questions = messages.filter((message) => message.kind === 'question').length;
  const lost = Math.max(0, questions - asked.length);

  const items: AgentTimelineItem[] = [];
  let next = 0;
  const flush = (until: (i: number) => boolean) => {
    while (next < steps.length && until(next)) {
      items.push({
        kind: 'step',
        key: `step-${steps[next]!.index}`,
        step: steps[next]!,
        part: parts[next]!,
        waited: waitedAfter(steps, next),
      });
      next += 1;
    }
  };

  let question = 0;
  let answers = 0;
  let resumes = 0;
  let followUps = 0;
  let previous: RunMessageOutput['kind'] | null = null;
  for (const message of messages) {
    if (message.kind === 'question') {
      question += 1;
      const target = asked[question - 1 - lost];
      if (target !== undefined) flush((i) => i <= target);
      items.push({
        kind: 'question',
        key: `question-${question}`,
        text: message.text,
        options: message.options ?? null,
        recommendation: message.recommendation ?? null,
        at: message.at,
      });
    } else if (message.kind === 'answer') {
      // An answer that no Question came before is the resume after the usage limit.
      if (previous === 'question') {
        answers += 1;
        items.push({
          kind: 'answer',
          key: `answer-${answers}`,
          text: message.text,
          at: message.at,
        });
      } else {
        resumes += 1;
        // Placed by the clock, but never past a step whose Question is still to come.
        const sent = Date.parse(message.at);
        let limit = steps.findIndex((step, i) => i >= next && step.outcome === 'question');
        limit = limit === -1 ? steps.length : limit;
        let last = -1;
        for (let i = next; i < limit; i += 1) {
          const started = steps[i]!.startedAt;
          if (started !== null && Date.parse(started) < sent) last = i;
        }
        flush((i) => i <= last);
        items.push({
          kind: 'resumed',
          key: `resumed-${resumes}`,
          text: message.text,
          step: steps[next]?.index ?? null,
          at: message.at,
        });
      }
    } else if (message.kind === 'part_end' && message.end) {
      flush((i) => parts[i]! <= followUps);
      items.push({
        kind: 'part_end',
        key: `part-end-${followUps}`,
        part: followUps,
        end: message.end,
        text: message.text,
        at: message.at,
      });
    } else if (message.kind === 'follow_up') {
      followUps += 1;
      const number = followUps;
      flush((i) => parts[i]! < number);
      items.push({
        kind: 'follow_up',
        key: `follow-up-${number}`,
        number,
        text: message.text,
        bringUp: message.source === 'bring_up_to_date',
        findingsHanded: message.findingsHanded ?? null,
        prepared: followUpSource(message),
        mergedCommit: message.mergedCommit ?? null,
        at: message.at,
      });
    }
    previous = message.kind;
  }
  flush(() => true);
  return items;
}
