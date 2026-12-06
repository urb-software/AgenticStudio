import { CutText } from './cut-text.js';
import type { IssueCommentData } from './issue-comment-data.js';
import type { LogRedaction } from './log-redaction.js';

/** Control characters other than the line break and the tab (PostgreSQL's JSON cannot hold NUL). */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

/**
 * The comments of an Issue the worker read, untrusted: redacted, cleaned and cut again, and at
 * most the newest {@link IssueComments.MAX} kept.
 */
export class IssueComments {
  static readonly MAX = 100;
  static readonly BODY_MAX_BYTES = 8 * 1024;
  static readonly AUTHOR_MAX_LENGTH = 100;
  static readonly REASON_MAX_LENGTH = 500;
  static readonly UNREADABLE = 'The comments of the Issue could not be read.';

  private constructor(
    readonly comments: readonly IssueCommentData[],
    readonly cut: boolean,
    readonly failed: { reason: string } | undefined,
  ) {}

  static load(
    raw: {
      comments: readonly IssueCommentData[];
      commentsCut: boolean;
      commentsFailed?: { reason: string } | undefined;
    },
    redaction: LogRedaction,
  ): IssueComments {
    if (raw.commentsFailed !== undefined) {
      const reason = redaction
        .text(raw.commentsFailed.reason)
        .replace(CONTROL, '')
        .trim()
        .slice(0, IssueComments.REASON_MAX_LENGTH)
        .trim();
      return new IssueComments([], false, { reason: reason || IssueComments.UNREADABLE });
    }
    const seen = new Set<string>();
    const unique = raw.comments.filter((comment) => {
      if (seen.has(comment.id)) return false;
      seen.add(comment.id);
      return true;
    });
    const kept = unique.slice(-IssueComments.MAX);
    return new IssueComments(
      kept.map((comment) => IssueComments.clean(comment, redaction)),
      raw.commentsCut || kept.length < unique.length,
      undefined,
    );
  }

  /** Comments as storage holds them. */
  static restore(raw: {
    comments?: readonly IssueCommentData[] | undefined;
    commentsCut?: boolean | undefined;
    commentsFailed?: { reason: string } | undefined;
  }): IssueComments {
    return new IssueComments(
      (raw.comments ?? []).map((comment) => ({ ...comment })),
      raw.commentsCut ?? false,
      raw.commentsFailed === undefined ? undefined : { ...raw.commentsFailed },
    );
  }

  private static clean(comment: IssueCommentData, redaction: LogRedaction): IssueCommentData {
    const text = CutText.of(
      redaction.text(comment.body.replace(/\r\n?/g, '\n')).replace(CONTROL, ''),
      IssueComments.BODY_MAX_BYTES,
    );
    // At the last line break when one is in the second half, so no line is left half written.
    const lineEnd = text.cut ? text.text.lastIndexOf('\n') : -1;
    const author = comment.author.slice(0, IssueComments.AUTHOR_MAX_LENGTH);
    return {
      id: comment.id,
      // A login that redaction would change is no login: it is not shown half-masked.
      author: author.length > 0 && redaction.text(author) === author ? author : 'unknown',
      createdAt: comment.createdAt,
      body: lineEnd > text.text.length / 2 ? text.text.slice(0, lineEnd) : text.text,
      bodyCut: comment.bodyCut || text.cut,
    };
  }
}
