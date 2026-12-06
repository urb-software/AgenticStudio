import {
  cutToBytes,
  ISSUE_COMMENT_AUTHOR_MAX_LENGTH,
  ISSUE_COMMENT_BODY_MAX_BYTES,
  ISSUE_COMMENTS_MAX,
  type IssueComment,
  ISSUE_LABEL_MAX_LENGTH,
  ISSUE_LABELS_MAX,
  ISSUE_TITLE_MAX_LENGTH,
  ISSUES_MAX,
  type IssueListResult,
  type IssueResult,
  type ProjectLookupPayload,
  TASK_MAX_LENGTH,
} from '@agentic-studio/contracts';
import {
  GitHubPullRequests,
  type IssueCommentReport,
  type IssueReader,
  type IssueReport,
  parseGitHubRemote,
  PullRequestFailedError,
} from './github.js';
import { LookupRefusal, NOT_CONFIGURED, refusalOf } from './lookup-refusal.js';

export interface IssueLookupOptions {
  /** The Agent account on GitHub: its token (when configured) and the REST API's base URL. */
  github: { token?: string; apiUrl: string };
  /** A development or test worker: `file://` fixture remotes name a repository too. */
  allowFileRemotes: boolean;
  /** Builds the reader (default: {@link GitHubPullRequests}). */
  issueReader?: (github: { token: string; apiUrl: string }) => IssueReader;
  /** Where the worker's own log of an unexpected failure goes; never shown to the operator. */
  log?: (message: string) => void;
}

/** What a Project lookup came to, for the answer of the kind it was asked as. */
export type IssueLookupAnswer =
  { kind: 'issue_list'; result: IssueListResult } | { kind: 'issue'; result: IssueResult };

/**
 * Reads the Project's own repository's Issues for a claimed lookup, with GET requests only. The
 * repository is the one Studio named in the lookup; nothing the operator typed reaches a request.
 * Everything read is cut to the bounds of the worker protocol. Throws {@link LookupRefusal}.
 */
export async function readIssueLookup(
  lookup: ProjectLookupPayload,
  options: IssueLookupOptions,
  signal: AbortSignal,
): Promise<IssueLookupAnswer> {
  const repository = parseGitHubRemote(lookup.repository.remoteUrl, options.allowFileRemotes);
  if (!repository) {
    throw new LookupRefusal(
      'scope_mismatch',
      'Git host not supported: lookups work only for GitHub repositories.',
    );
  }
  const token = options.github.token;
  if (!token) throw new LookupRefusal('failed', NOT_CONFIGURED);
  const reader = (options.issueReader ?? defaultReader)({ token, apiUrl: options.github.apiUrl });
  const where = { owner: repository.owner, repo: repository.repo };
  const name = `${repository.owner}/${repository.repo}`;
  try {
    if (lookup.kind === 'issue_list') {
      const issues = await reader.openIssues(where, lookup.search, ISSUES_MAX, signal);
      return {
        kind: 'issue_list',
        result: { issues: issues.filter((issue) => !issue.isPullRequest).map(summaryOf) },
      };
    }
    if (lookup.number === undefined) {
      throw new LookupRefusal('failed', 'The lookup does not say which Issue to read.');
    }
    const number = lookup.number;
    let report: IssueReport;
    try {
      report = await reader.issue(where, number, signal);
    } catch (error) {
      if (
        error instanceof PullRequestFailedError &&
        error.status === 404 &&
        error.retryAfterSeconds === undefined
      ) {
        throw new LookupRefusal('failed', `Issue #${number} was not found in ${name}.`);
      }
      throw error;
    }
    if (report.isPullRequest) {
      throw new LookupRefusal('failed', `#${number} is a pull request of ${name}, not an Issue.`);
    }
    if (!isIssuePageOf(report.url, name, number)) {
      throw new LookupRefusal(
        'scope_mismatch',
        `The answer is not Issue #${number} of ${name}, so nothing was read.`,
      );
    }
    const comments = await commentsOf(reader, where, report.number, options.log, signal);
    return { kind: 'issue', result: { ...issueOf(report), ...comments } };
  } catch (error) {
    throw refusalOf(error, 'the Issues are read');
  }
}

function defaultReader(github: { token: string; apiUrl: string }): IssueReader {
  return new GitHubPullRequests(github);
}

/** The link of the Issue's own page in the repository, whatever the case of its name. */
function isIssuePageOf(url: string, repository: string, number: number): boolean {
  try {
    return new URL(url).pathname.toLowerCase() === `/${repository}/issues/${number}`.toLowerCase();
  } catch {
    return false;
  }
}

/** `text` cut to at most `max` UTF-16 code units, never inside a surrogate pair. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = /[\uD800-\uDBFF]/.test(text.charAt(max - 1)) ? max - 1 : max;
  return text.slice(0, end);
}

function titleOf(report: Pick<IssueReport, 'title' | 'number'>): string {
  return cut(report.title.trim(), ISSUE_TITLE_MAX_LENGTH) || `Issue #${report.number}`;
}

function summaryOf(report: IssueReport): IssueListResult['issues'][number] {
  return {
    number: report.number,
    title: titleOf(report),
    labels: report.labels
      .map((label) => cut(label.trim(), ISSUE_LABEL_MAX_LENGTH))
      .filter((label) => label.length > 0)
      .slice(0, ISSUE_LABELS_MAX),
    updatedAt: report.updatedAt,
  };
}

/** The text cut so that the title, a blank line and the text fit the Task: at a line when it can. */
function issueOf(
  report: IssueReport,
): Omit<IssueResult, 'comments' | 'commentsCut' | 'commentsFailed'> {
  const title = titleOf(report);
  const room = TASK_MAX_LENGTH - title.length - 2;
  const body = report.body;
  const base = { number: report.number, title, url: report.url };
  if (body.length <= room) return { ...base, body, bodyCut: false };
  const part = cut(body, room);
  // At the last line break when one is in the second half, so no line is left half written.
  const lineEnd = part.lastIndexOf('\n');
  return {
    ...base,
    body: lineEnd > part.length / 2 ? part.slice(0, lineEnd) : part,
    bodyCut: true,
  };
}

/** What the operator reads when the comments could not be read for a reason Studio has no words for. */
const COMMENTS_FAILED = 'The comments of the Issue could not be read.';

/** Control characters other than the line break and the tab. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

/**
 * The comments of an Issue, oldest first, without the Agent account's own: at most the newest
 * {@link ISSUE_COMMENTS_MAX}. A failed read does not fail the Issue: it answers no comments and
 * says why. Never throws unless the worker is stopping.
 */
async function commentsOf(
  reader: IssueReader,
  where: { owner: string; repo: string },
  number: number,
  log: ((message: string) => void) | undefined,
  signal: AbortSignal,
): Promise<Pick<IssueResult, 'comments' | 'commentsCut' | 'commentsFailed'>> {
  try {
    const agent = (await reader.viewer(signal)).toLowerCase();
    const listing = await reader.issueComments(where, number, signal);
    const seen = new Set<number>();
    const kept: IssueComment[] = [];
    for (const entry of listing.items) {
      const comment = commentOf(entry);
      if (comment === undefined || seen.has(entry.id) || entry.author.toLowerCase() === agent) {
        continue;
      }
      seen.add(entry.id);
      kept.push(comment);
    }
    kept.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || Number(a.id) - Number(b.id));
    const comments = kept.slice(-ISSUE_COMMENTS_MAX);
    return { comments, commentsCut: listing.more || comments.length < kept.length };
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof PullRequestFailedError)) {
      log?.(
        `Reading the comments of Issue ${number} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return {
      comments: [],
      commentsCut: false,
      commentsFailed: {
        reason: error instanceof PullRequestFailedError ? error.message : COMMENTS_FAILED,
      },
    };
  }
}

/** A comment as the protocol has it, or `undefined` when it has no usable id or time. */
function commentOf(entry: IssueCommentReport): IssueComment | undefined {
  const time = Date.parse(entry.createdAt);
  if (!Number.isSafeInteger(entry.id) || entry.id < 0 || !Number.isFinite(time)) return undefined;
  const clean = entry.body.replace(/\r\n?/g, '\n').replace(CONTROL, '');
  const { text, cut } = cutToBytes(clean, ISSUE_COMMENT_BODY_MAX_BYTES);
  // At the last line break when one is in the second half, so no line is left half written.
  const lineEnd = cut ? text.lastIndexOf('\n') : -1;
  return {
    id: String(entry.id),
    author: entry.author.slice(0, ISSUE_COMMENT_AUTHOR_MAX_LENGTH) || 'ghost',
    createdAt: new Date(time).toISOString(),
    body: lineEnd > text.length / 2 ? text.slice(0, lineEnd) : text,
    bodyCut: cut,
  };
}
