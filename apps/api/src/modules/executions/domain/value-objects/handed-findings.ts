import type { RunPhaseFinding } from './run-phase-finding.js';

/**
 * The open findings a Follow-up carried, taken from the review when it was requested: the work
 * Phase they go to, what the review found and its report (`null` when it wrote none).
 */
export interface HandedFindings {
  phase: number;
  items: RunPhaseFinding[];
  report: string | null;
}
