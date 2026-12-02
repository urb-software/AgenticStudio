import { StepBudget } from './step-budget.js';
import { RunFailure } from './run-failure.js';
import type { RunLimits } from './run-limits.js';

export interface RunProgressData {
  stepCount: number;
  stepsBeforePart: number;
  followUpCount: number;
  followUpQueued: boolean;
  /** Cleared when the step's result is reported: Studio's time-limit backstop then stops. */
  stepStartedAt: Date | null;
  waitingSince: Date | null;
  /** Working copy retention counts a Run with a pull request idle from here. */
  lastActivityAt: Date;
  limits: RunLimits;
  /** Whether the Run records Token usage; left out, it does (only older Runs do not). */
  usageTracked?: boolean;
  /** Run steps that stopped before the CLI reported figures; 0 when left out. */
  stepsWithoutFigures?: number;
}

export class RunProgress {
  readonly stepCount: number;
  readonly stepsBeforePart: number;
  readonly followUpCount: number;
  readonly followUpQueued: boolean;
  readonly stepStartedAt: Date | null;
  readonly waitingSince: Date | null;
  readonly lastActivityAt: Date;
  readonly limits: RunLimits;
  readonly usageTracked: boolean;
  readonly stepsWithoutFigures: number;

  private constructor(stored: RunProgressData) {
    this.stepCount = stored.stepCount;
    this.stepsBeforePart = stored.stepsBeforePart;
    this.followUpCount = stored.followUpCount;
    this.followUpQueued = stored.followUpQueued;
    this.stepStartedAt = stored.stepStartedAt;
    this.waitingSince = stored.waitingSince;
    this.lastActivityAt = stored.lastActivityAt;
    this.limits = stored.limits;
    this.usageTracked = stored.usageTracked ?? true;
    this.stepsWithoutFigures = stored.stepsWithoutFigures ?? 0;
  }

  static start(limits: RunLimits, now: Date): RunProgress {
    return new RunProgress({
      stepCount: 0,
      stepsBeforePart: 0,
      followUpCount: 0,
      followUpQueued: false,
      stepStartedAt: null,
      waitingSince: null,
      lastActivityAt: now,
      limits: { ...limits },
      usageTracked: true,
      stepsWithoutFigures: 0,
    });
  }

  static restore(stored: RunProgressData): RunProgress {
    return new RunProgress(stored);
  }

  with(patch: Partial<RunProgressData>): RunProgress {
    return new RunProgress({ ...this.toData(), ...patch });
  }

  toData(): RunProgressData {
    return {
      stepCount: this.stepCount,
      stepsBeforePart: this.stepsBeforePart,
      followUpCount: this.followUpCount,
      followUpQueued: this.followUpQueued,
      stepStartedAt: this.stepStartedAt,
      waitingSince: this.waitingSince,
      lastActivityAt: this.lastActivityAt,
      limits: this.limits,
      usageTracked: this.usageTracked,
      stepsWithoutFigures: this.stepsWithoutFigures,
    };
  }

  get inFollowUp(): boolean {
    return this.followUpCount > 0;
  }

  get stepsInPart(): number {
    return Math.max(0, this.stepCount - this.stepsBeforePart);
  }

  get reachedStepTotal(): boolean {
    return this.stepCount >= this.limits.maxTotalSteps;
  }

  /** The highest step number the current part may take. */
  get stepBudget(): number {
    return StepBudget.of({
      stepsBeforePart: this.stepsBeforePart,
      maxSteps: this.limits.maxSteps,
      maxTotalSteps: this.limits.maxTotalSteps,
      inWorkflow: false,
    }).limit;
  }

  allowsStep(index: number): boolean {
    return index <= this.stepBudget;
  }

  /** The Run's total allowance, which bounds a Workflow's Phases together. */
  totalStepLimitFailure(): RunFailure {
    const { maxTotalSteps } = this.limits;
    return RunFailure.of(
      'step_limit',
      `The run reached its total limit of ${maxTotalSteps} run ${maxTotalSteps === 1 ? 'step' : 'steps'}; no further step was started.`,
    );
  }

  stepLimitFailure(): RunFailure {
    const { maxSteps } = this.limits;
    const steps = `${maxSteps} run ${maxSteps === 1 ? 'step' : 'steps'}`;
    return RunFailure.of(
      'step_limit',
      this.inFollowUp
        ? `The Follow-up reached its limit of ${steps}; no further step was started.`
        : `The run reached its limit of ${steps}; no further step was started.`,
    );
  }
}
