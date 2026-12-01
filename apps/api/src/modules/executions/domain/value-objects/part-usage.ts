import type { RoundUsage } from './round-usage.js';
import type { RunUsage } from './run-usage.js';

/** What one part of a Run used in a Phase, with its rounds when it had more than one. */
export interface PartUsage {
  /** 0 for the first run, then 1, 2, ... for each Follow-up. */
  part: number;
  usage: RunUsage;
  rounds: readonly RoundUsage[];
}
