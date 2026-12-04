/** One listed Issue; its text is untrusted and already redacted. */
export interface IssueSummary {
  number: number;
  title: string;
  labels: readonly string[];
  updatedAt: string;
}
