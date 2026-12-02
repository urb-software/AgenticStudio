import { describe, expect, it } from 'vitest';
import { StepBudget } from '../step-budget.js';

const facts = { stepsBeforePart: 0, maxSteps: 10, maxTotalSteps: 50, inWorkflow: false };

describe('StepBudget', () => {
  it('is the steps before the current part plus the part’s limit', () => {
    expect(StepBudget.of(facts).limit).toBe(10);
    expect(StepBudget.of({ ...facts, stepsBeforePart: 49 }).limit).toBe(59);
  });

  it('is bounded by the total for a Workflow Run only', () => {
    expect(StepBudget.of({ ...facts, stepsBeforePart: 49, inWorkflow: true }).limit).toBe(50);
    expect(StepBudget.of({ ...facts, inWorkflow: true }).limit).toBe(10);
  });
});
