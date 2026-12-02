export interface StepBudgetFacts {
  /** The Run steps taken before the current part. */
  stepsBeforePart: number;
  /** The most Run steps one part may take. */
  maxSteps: number;
  maxTotalSteps: number;
  inWorkflow: boolean;
}

/** The highest Run step number a Run may still take; a Workflow's total bounds it further. */
export class StepBudget {
  private constructor(readonly limit: number) {}

  static of(facts: StepBudgetFacts): StepBudget {
    const part = facts.stepsBeforePart + facts.maxSteps;
    return new StepBudget(facts.inWorkflow ? Math.min(part, facts.maxTotalSteps) : part);
  }
}
