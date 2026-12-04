import type { LogRedaction } from './log-redaction.js';

/** Control characters other than the line break and the tab (PostgreSQL's JSON cannot hold NUL). */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

/**
 * Text of an Issue from the Git host, which anyone may write on a public repository: redacted
 * with the log rules, without control characters, with line breaks normalised, and cut to a limit.
 */
export class IssueText {
  private constructor(
    readonly text: string,
    readonly cut: boolean,
  ) {}

  /** Redacts and cleans; cuts to `maxLength` UTF-16 code units, at a line break when one is near. */
  static of(raw: string, maxLength: number, redaction: LogRedaction): IssueText {
    const clean = redaction.text(raw.replace(/\r\n?/g, '\n')).replace(CONTROL, '');
    if (clean.length <= maxLength) return new IssueText(clean, false);
    let end = maxLength;
    // Never leave half of a surrogate pair.
    const last = clean.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end -= 1;
    const lineEnd = clean.lastIndexOf('\n', end - 1);
    if (lineEnd > end / 2) end = lineEnd;
    return new IssueText(clean.slice(0, end), true);
  }
}
