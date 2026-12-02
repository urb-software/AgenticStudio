import type { RunMessageOutput, RunOutput } from '../../../../platform/api';
import type { RunStepFacts } from '../../components/run-steps-model';
import { followUpSource, type TimelineMark } from './run-timeline-model';

/** One Run step of a Run started with an agent. */
export interface StepItem {
  kind: 'step';
  key: string;
  step: RunStepFacts;
  /** 0 for the first part of the Run, n for Follow-up n. */
  part: number;
}

export type AgentTimelineItem = StepItem | TimelineMark;

/**
 * The part a step belongs to: its own, else the part of the step before it; a step with no stored
 * row that is the newest runs in the part the Run is in.
 */
function partsOf(run: RunOutput, steps: readonly RunStepFacts[]): number[] {
  let carried = 0;
  return steps.map((step, i) => {
    const own =
      step.part ?? (step.phase === undefined && i === steps.length - 1 ? run.followUps : null);
    carried = own ?? carried;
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
        // The step that went on started again after the answer; the ones before it did not.
        const sent = Date.parse(message.at);
        flush((i) => {
          const started = steps[i]!.startedAt;
          return started !== null && Date.parse(started) < sent;
        });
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
