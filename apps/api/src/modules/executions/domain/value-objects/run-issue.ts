/** The GitHub Issue a Run's Task was taken from, as it was when chosen. */
export interface RunIssueData {
  readonly number: number;
  /** Redacted text. */
  readonly title: string;
  readonly url: string;
}

/** Set when the Run starts and never changed afterwards; a later edit of the Issue changes nothing. */
export class RunIssue {
  private constructor(
    readonly number: number,
    readonly title: string,
    readonly url: string,
  ) {}

  static restore(data: RunIssueData): RunIssue {
    if (!Number.isInteger(data.number) || data.number < 1) {
      throw new TypeError('The number of a Run issue is a positive integer.');
    }
    return new RunIssue(data.number, data.title, data.url);
  }

  toData(): RunIssueData {
    return { number: this.number, title: this.title, url: this.url };
  }
}
