import { GitHubRepository } from './git-hub-repository.js';
import type { IssueCommentData } from './issue-comment-data.js';
import { IssueComments } from './issue-comments.js';
import { IssueList } from './issue-list.js';
import { IssueText } from './issue-text.js';
import type { LogRedaction } from './log-redaction.js';
import { TASK_MAX_LENGTH } from './task.js';

export interface IssueDetailsData {
  number: number;
  title: string;
  body: string;
  bodyCut: boolean;
  url: string;
  /** Oldest first, without the Agent account's own; empty when they could not be read. */
  comments: readonly IssueCommentData[];
  /** Comments were left out: more than were read, or more than a hundred. */
  commentsCut: boolean;
  /** Why the comments could not be read; absent when they were. */
  commentsFailed?: { reason: string };
}

/**
 * One Issue as the worker read it: untrusted text, redacted and fitted to the Task (title, a blank
 * line and text together), and a link that is the Issue's own page in the Project's repository.
 */
export class IssueDetails {
  private constructor(readonly data: IssueDetailsData) {}

  /** `null` when the link is not the page of this Issue in `repository`. */
  static load(
    raw: IssueDetailsData,
    repository: GitHubRepository,
    redaction: LogRedaction,
  ): IssueDetails | null {
    if (!IssueDetails.isIssuePageOf(raw.url, repository, raw.number)) return null;
    const title = IssueText.of(raw.title, IssueList.TITLE_MAX_LENGTH, redaction).text.trim();
    if (title.length === 0) return null;
    const room = TASK_MAX_LENGTH - title.length - 2;
    const body = IssueText.of(raw.body, room, redaction);
    const comments = IssueComments.load(raw, redaction);
    return new IssueDetails({
      number: raw.number,
      title,
      body: body.text,
      bodyCut: raw.bodyCut || body.cut,
      url: raw.url,
      comments: comments.comments,
      commentsCut: comments.cut,
      ...(comments.failed === undefined ? {} : { commentsFailed: comments.failed }),
    });
  }

  /** An Issue as storage holds it. */
  static restore(
    data: Omit<IssueDetailsData, 'comments' | 'commentsCut'> &
      Partial<Pick<IssueDetailsData, 'comments' | 'commentsCut'>>,
  ): IssueDetails {
    const comments = IssueComments.restore(data);
    return new IssueDetails({
      number: data.number,
      title: data.title,
      body: data.body,
      bodyCut: data.bodyCut,
      url: data.url,
      comments: comments.comments,
      commentsCut: comments.cut,
      ...(comments.failed === undefined ? {} : { commentsFailed: comments.failed }),
    });
  }

  /** What the Task is filled with: the title, a blank line and the text. */
  get task(): string {
    return this.data.body.trim().length === 0
      ? this.data.title
      : `${this.data.title}\n\n${this.data.body}`;
  }

  private static isIssuePageOf(url: string, repository: GitHubRepository, number: number): boolean {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') return false;
    if (parsed.port || parsed.username || parsed.password) return false;
    return (
      parsed.pathname.toLowerCase() === `/${repository.fullName}/issues/${number}`.toLowerCase()
    );
  }
}
