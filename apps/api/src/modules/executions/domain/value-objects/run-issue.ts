/** The GitHub Issue a Run's Task was taken from, as it was when chosen. */
export interface RunIssueData {
  readonly number: number;
  /** Redacted text. */
  readonly title: string;
  readonly url: string;
  /** The comments of the Issue the operator added to the Task: how many, and by whom. */
  readonly comments: RunIssueComments;
}

/** Who wrote the comments added to the Task; the text itself is never kept on the Run. */
export interface RunIssueComments {
  readonly count: number;
  /** Distinct logins, in the order the comments were chosen; at most {@link RunIssue.AUTHORS_MAX}. */
  readonly authors: readonly string[];
}

/** Set when the Run starts and never changed afterwards; a later edit of the Issue changes nothing. */
export class RunIssue {
  static readonly AUTHORS_MAX = 20;

  private constructor(
    readonly number: number,
    readonly title: string,
    readonly url: string,
    readonly comments: RunIssueComments,
  ) {}

  /** `comments` is absent for a Run recorded before comments could be added. */
  static restore(data: Omit<RunIssueData, 'comments'> & { comments?: RunIssueComments }): RunIssue {
    if (!Number.isInteger(data.number) || data.number < 1) {
      throw new TypeError('The number of a Run issue is a positive integer.');
    }
    const comments = data.comments ?? { count: 0, authors: [] };
    return new RunIssue(data.number, data.title, data.url, {
      count: comments.count,
      authors: [...comments.authors],
    });
  }

  toData(): RunIssueData {
    return {
      number: this.number,
      title: this.title,
      url: this.url,
      comments: { count: this.comments.count, authors: [...this.comments.authors] },
    };
  }
}
