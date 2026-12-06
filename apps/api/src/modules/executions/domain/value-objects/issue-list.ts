import { IssueText } from './issue-text.js';
import type { IssueSummary } from './issue-summary.js';
import type { LogRedaction } from './log-redaction.js';

/** The open Issues the worker listed: at most {@link IssueList.MAX}, redacted, bounded again. */
export class IssueList {
  static readonly MAX = 50;
  static readonly TITLE_MAX_LENGTH = 256;
  static readonly LABELS_MAX = 20;
  static readonly LABEL_MAX_LENGTH = 50;

  private constructor(readonly issues: readonly IssueSummary[]) {}

  /** Titles and labels are redacted, and an entry whose title redaction empties is left out. */
  static load(raw: readonly IssueSummary[], redaction: LogRedaction): IssueList {
    const issues: IssueSummary[] = [];
    for (const issue of raw.slice(0, IssueList.MAX)) {
      const title = IssueText.of(issue.title, IssueList.TITLE_MAX_LENGTH, redaction).text.trim();
      if (title.length === 0) continue;
      issues.push({
        number: issue.number,
        title,
        labels: issue.labels
          .slice(0, IssueList.LABELS_MAX)
          .map((label) => IssueText.of(label, IssueList.LABEL_MAX_LENGTH, redaction).text.trim())
          .filter((label) => label.length > 0),
        updatedAt: issue.updatedAt,
      });
    }
    return new IssueList(issues);
  }

  /** A list as storage holds it. */
  static restore(issues: readonly IssueSummary[]): IssueList {
    return new IssueList(issues.map((issue) => ({ ...issue, labels: [...issue.labels] })));
  }
}
