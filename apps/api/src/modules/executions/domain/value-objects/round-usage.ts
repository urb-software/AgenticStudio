import type { RunUsage } from './run-usage.js';

/** What one round of a Phase used. */
export interface RoundUsage {
  round: number;
  usage: RunUsage;
}
