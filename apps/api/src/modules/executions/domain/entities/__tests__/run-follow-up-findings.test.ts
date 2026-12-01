import { describe, expect, it } from 'vitest';
import { EmptyFollowUpError, NoOpenFindingsError } from '../../errors/run-errors.js';
import type { RunWorkflowItem } from '../../value-objects/run-workflow.js';
import { RunFailure } from '../../value-objects/run-failure.js';
import { Task } from '../../value-objects/task.js';
import { Run } from '../run.js';
import { phaseAgent, WORKFLOW_COMMIT, workflowRun } from './workflow-run-fixtures.js';

const AT = new Date('2026-11-15T12:00:00.000Z');
const WORKER = '7d1f3a5c-9e2b-4c6d-8a0e-1b3d5f7a9c2e';
const WORKING_COPY = { runBranch: 'studio/run', commits: [], hasUncommittedChanges: true };
const AVAILABLE = { workerAvailable: true, providerAvailable: true };

const ONE_WORK: RunWorkflowItem[] = [
  { id: 'build', kind: 'work', agent: 'builder' },
  { id: 'check', kind: 'review', agent: 'reviewer' },
];
const TWO_WORK: RunWorkflowItem[] = [
  { id: 'build', kind: 'work', agent: 'builder' },
  { id: 'polish', kind: 'work', agent: 'polisher' },
  { id: 'check', kind: 'review', agent: 'reviewer' },
];

function workflow(items: RunWorkflowItem[], sendBacks = 0): Run {
  const phases = items.filter((item) => item.kind !== 'checkpoint');
  const agents = phases.map((item) => phaseAgent((item as { agent: string }).agent));
  return Run.start({
    id: '0b8e5c2d-1f3a-4d6e-9a7b-2c4d6e8f0a1b',
    projectId: '3a5c7e9b-2d4f-4a6c-8e0b-1d3f5a7c9e2b',
    provider: agents[0]!.provider,
    agent: agents[0]!,
    workflow: {
      record: { name: 'build-and-review', commit: WORKFLOW_COMMIT, items, sendBacks },
      phaseAgents: agents,
    },
    task: Task.of('Add a health check'),
    startCommit: 'a'.repeat(40),
    remoteUrl: 'https://git.example.test/a.git',
    integrationBranch: 'dev',
    limits: { stepMinutes: 60, maxSteps: 3, waitingDays: 14, maxTotalSteps: 20 },
    now: AT,
  });
}

type Next = Parameters<Run['reportStep']>[5];

function step(run: Run, next: Next, record: object = {}, summary = 'Done.'): void {
  const index = run.progress.stepCount + 1;
  run.claimBy(WORKER, AT);
  run.reportState(WORKER, { state: 'running', failure: null }, AT);
  run.reportStep(
    WORKER,
    {
      kind: 'start',
      index,
      result: { outcome: 'done', summary, ...record },
      sessionRef: `session-${run.currentPhase}`,
      ...record,
    },
    WORKING_COPY,
    [],
    AT,
    next,
  );
}

const FINDINGS = [{ text: 'Wrong.', file: 'src/a.ts', line: 3 }, { text: 'Also wrong.' }];
const REPORT = 'It is close, but not right.';

/** Every Phase ran, and the review asked for changes; no send-back was left. */
function notPassed(items = ONE_WORK, sendBacks = 0, summary = REPORT): Run {
  const run = workflow(items, sendBacks);
  const reviewAt = items.length - 1;
  for (let position = 0; position < reviewAt; position += 1) {
    step(run, { kind: 'phase', position: position + 1 });
  }
  const findings = summary === '' ? [] : FINDINGS;
  step(run, { kind: 'end' }, { verdict: 'changes_requested', findings }, summary);
  run.reportState(WORKER, { state: 'succeeded', failure: null, delivery: { outcome: 'none' } }, AT);
  return run;
}

describe('the open findings of a Workflow Run', () => {
  it('are the findings and the report of the last review that asked for changes', () => {
    const run = notPassed();

    expect(run.openReview).toEqual({ position: 1, findings: FINDINGS, report: REPORT });
  });

  it('are none for a Run whose review approved, or that has no review', () => {
    const run = workflow(ONE_WORK);
    step(run, { kind: 'phase', position: 1 });
    step(run, { kind: 'end' }, { verdict: 'approved', findings: [] });

    expect(run.openReview).toBeNull();
    expect(workflowRun().openReview).toBeNull();
  });
});

describe('a Follow-up that carries the open findings', () => {
  it('records them with the Follow-up, copied, and the Phase they go to', () => {
    const run = notPassed();

    run.followUp('Mind the edge cases.', AT, AVAILABLE, undefined, { target: 0 });

    expect(run.conversation.messages.at(-1)).toMatchObject({
      kind: 'follow_up',
      text: 'Mind the edge cases.',
      findings: { phase: 0, items: FINDINGS, report: REPORT },
    });
    expect(run.sendBacksUsed).toBe(0);
  });

  it('hands them to the work Phase it starts at, beside the operator text', () => {
    const run = notPassed();
    run.followUp('Mind the edge cases.', AT, AVAILABLE, undefined, { target: 0 });

    expect(run.handOut()).toMatchObject({
      kind: 'resume',
      answer: 'Mind the edge cases.',
      reason: 'follow_up',
    });
    expect(run.followUpClaim).toEqual({ findings: FINDINGS, report: REPORT });
  });

  it('tells the agent in Studio own words to address them when the text is empty', () => {
    const run = notPassed();
    run.followUp('', AT, AVAILABLE, undefined, { target: 0 });

    const handOut = run.handOut();

    expect(handOut).toMatchObject({ kind: 'resume', reason: 'follow_up' });
    expect((handOut as { answer: string }).answer).toMatch(/review did not pass/);
    expect((handOut as { answer: string }).answer).toMatch(/open finding/);
  });

  it('goes to the work Phase the review sends work back to, the earlier ones getting the text', () => {
    const run = notPassed(TWO_WORK);
    run.followUp('Mind the edge cases.', AT, AVAILABLE, undefined, { target: 1 });

    expect(run.currentPhase).toBe(0);
    expect(run.followUpClaim).toBeNull();
    expect(run.handOut()).toMatchObject({ kind: 'resume', answer: 'Mind the edge cases.' });

    run.claimBy(WORKER, AT);
    run.reportState(WORKER, { state: 'running', failure: null }, AT);
    run.reportStep(
      WORKER,
      { kind: 'resume', index: 4, result: { outcome: 'done', summary: 'Again.' } },
      WORKING_COPY,
      [],
      AT,
      { kind: 'phase', position: 1 },
    );

    expect(run.currentPhase).toBe(1);
    expect(run.followUpClaim).toEqual({ findings: FINDINGS, report: REPORT });
    expect(run.handOut()).toMatchObject({
      kind: 'next_phase',
      session: { answer: 'Mind the edge cases.', reason: 'follow_up' },
    });
  });

  it('gives an earlier Phase a sentence of its own when the text is empty', () => {
    const run = notPassed(TWO_WORK);
    run.followUp('', AT, AVAILABLE, undefined, { target: 1 });

    const first = (run.handOut() as { answer: string }).answer;

    expect(first).toMatch(/no text from the operator/i);
    expect(first).not.toMatch(/address each/i);
  });

  it('is carried once: not when the Phase it goes to has begun the part', () => {
    const run = notPassed();
    run.followUp('Fix.', AT, AVAILABLE, undefined, { target: 0 });
    run.claimBy(WORKER, AT);
    run.reportState(WORKER, { state: 'running', failure: null }, AT);

    expect(run.followUpClaim).toBeNull();
  });

  it('is refused for a Run whose review passed', () => {
    const passed = workflow(ONE_WORK);
    step(passed, { kind: 'phase', position: 1 });
    step(passed, { kind: 'end' }, { verdict: 'approved', findings: [] });
    passed.reportState(
      WORKER,
      { state: 'succeeded', failure: null, delivery: { outcome: 'none' } },
      AT,
    );

    expect(() =>
      passed.followUp('Fix.', AT, AVAILABLE, undefined, { include: true, target: 0 }),
    ).toThrow(NoOpenFindingsError);
    expect(passed.currentPart).toBe(0);
  });

  it('keeps what it recorded when the review runs again in the part', () => {
    const run = notPassed();
    run.followUp('Fix.', AT, AVAILABLE, undefined, { target: 0 });
    step(run, { kind: 'phase', position: 1 }, {}, 'Fixed.');
    step(run, { kind: 'end' }, { verdict: 'approved', findings: [] }, 'Fine now.');

    expect(run.openReview).toBeNull();
    expect(run.conversation.messages.find((message) => message.kind === 'follow_up')).toMatchObject(
      { findings: { items: FINDINGS } },
    );
  });

  it('needs a text when no findings go along', () => {
    const run = notPassed();

    expect(() => run.followUp('', AT, AVAILABLE, undefined, { include: false, target: 0 })).toThrow(
      EmptyFollowUpError,
    );
  });
});

describe('the rules of a Follow-up that may carry the open findings', () => {
  const sent = (run: Run, text: string, carry?: { include?: boolean; target: number | null }) =>
    run.followUp(text, AT, AVAILABLE, undefined, carry);

  it('carries them by default when the review did not pass and a Phase can take them', () => {
    const run = notPassed();
    sent(run, 'Fix.', { target: 0 });

    expect(run.conversation.messages.at(-1)).toMatchObject({ findings: { phase: 0 } });
  });

  it('carries none when the box is cleared, or by default when no Phase can take them', () => {
    const cleared = notPassed();
    sent(cleared, 'Fix.', { include: false, target: 0 });
    const homeless = notPassed();
    sent(homeless, 'Fix.', { target: null });

    expect(cleared.conversation.messages.at(-1)).not.toHaveProperty('findings');
    expect(homeless.conversation.messages.at(-1)).not.toHaveProperty('findings');
  });

  it('refuses the findings when asked for and no Phase can take them', () => {
    expect(() => sent(notPassed(), 'Fix.', { include: true, target: null })).toThrow(
      NoOpenFindingsError,
    );
  });

  it('refuses an empty text when no findings go along, and the findings for a bring-up', () => {
    expect(() => sent(notPassed(), '', { target: null })).toThrow(EmptyFollowUpError);
    const run = notPassed();
    expect(() =>
      run.followUp('', AT, AVAILABLE, 'bring_up_to_date', { include: true, target: 0 }),
    ).toThrow(NoOpenFindingsError);
  });

  it('accepts the empty note of a bring-up, without findings', () => {
    const run = notPassed();
    run.followUp('', AT, AVAILABLE, 'bring_up_to_date');

    expect(run.conversation.messages.at(-1)).not.toHaveProperty('findings');
  });

  it('counts a report without findings as open, and nothing at all as not open', () => {
    const reportOnly = workflow(ONE_WORK);
    step(reportOnly, { kind: 'phase', position: 1 });
    step(reportOnly, { kind: 'end' }, { verdict: 'changes_requested', findings: [] }, REPORT);
    const nothing = workflow(ONE_WORK);
    step(nothing, { kind: 'phase', position: 1 });
    step(nothing, { kind: 'end' }, { verdict: 'changes_requested', findings: [] }, '  ');

    expect(reportOnly.openReview).toEqual({ position: 1, findings: [], report: REPORT });
    expect(nothing.openReview).toBeNull();
  });

  it('does not hand them again to a Phase that failed and is resumed after the usage limit', () => {
    const run = notPassed();
    sent(run, 'Fix.', { target: 0 });
    run.claimBy(WORKER, AT);
    run.reportState(WORKER, { state: 'running', failure: null }, AT);
    run.reportState(
      WORKER,
      { state: 'failed', failure: RunFailure.of('usage_limit', 'Limit reached.') },
      AT,
    );

    expect(run.followUpClaim).toBeNull();
  });

  it('does not hand them again in a send-back round inside the part', () => {
    const run = notPassed(ONE_WORK, 1);
    sent(run, 'Fix.', { target: 0 });
    step(run, { kind: 'phase', position: 1 }, {}, 'Fixed.');
    step(
      run,
      { kind: 'send_back', position: 0 },
      { verdict: 'changes_requested', findings: [{ text: 'Again.' }] },
      'Still wrong.',
    );

    expect(run.currentPhase).toBe(0);
    expect(run.sendBackClaim).not.toBeNull();
    expect(run.followUpClaim).toBeNull();
  });

  it('keeps handing what it recorded when the stored review is changed afterwards', () => {
    const run = notPassed();
    sent(run, 'Fix.', { target: 0 });

    run.phases[1]!.findings[0]!.text = 'Changed afterwards.';

    expect(run.followUpClaim?.findings[0]?.text).toBe('Wrong.');
  });
});
