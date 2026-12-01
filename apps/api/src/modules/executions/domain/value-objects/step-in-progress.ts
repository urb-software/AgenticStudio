import type { RunState } from './run-state.js';

/** Whether a Run has a Run step under way: the one the Run's end would leave without figures. */
export class StepInProgress {
  private constructor(private readonly under: boolean) {}

  static of(run: { state: RunState; stepStartedAt: Date | null }): StepInProgress {
    return new StepInProgress(run.state === 'running' && run.stepStartedAt !== null);
  }

  get isUnderWay(): boolean {
    return this.under;
  }
}
