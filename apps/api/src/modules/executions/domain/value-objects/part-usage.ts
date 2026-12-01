import type { RunUsage } from './run-usage.js';

/** What one part of a Run, and its rounds, used in a Phase. */
export interface PartUsage {
  /** 0 for the first run, then 1, 2, … for each Follow-up. */
  part: number;
  usage: RunUsage;
  /** Only when the Phase ran more than one round in the part. */
  rounds: readonly { round: number; usage: RunUsage }[];
}
