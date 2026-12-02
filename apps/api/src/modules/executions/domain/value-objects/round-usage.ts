import type { RunUsage } from './run-usage.js';

/** What one round of a Phase used. */
export interface RoundUsage {
  round: number;
  usage: RunUsage;
  /** The Run-wide index of the round's first Run step: the exact order, with no clock. */
  firstStep: number;
  /** The Run steps the round took. */
  steps: number;
}
