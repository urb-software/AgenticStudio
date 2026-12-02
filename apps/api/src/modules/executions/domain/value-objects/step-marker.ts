import type { RunEventKind } from './run-event-kind.js';

export interface StepMarker {
  stepIndex: number;
  kind: Extract<RunEventKind, 'step_started' | 'step_finished'>;
  at: Date;
}
