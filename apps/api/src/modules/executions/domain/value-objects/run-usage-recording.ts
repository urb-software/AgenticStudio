/** Whether a Run records Token usage, and how many of its steps stopped before figures came. */
export interface RunUsageRecording {
  readonly tracked: boolean;
  readonly stepsWithoutFigures: number;
}
