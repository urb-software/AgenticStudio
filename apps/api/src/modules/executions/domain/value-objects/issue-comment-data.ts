/** One comment of an Issue as stored and shown: untrusted text, already redacted and bounded. */
export interface IssueCommentData {
  /** The Git host's id for the comment, as digits; unique within the Issue. */
  id: string;
  author: string;
  createdAt: string;
  body: string;
  bodyCut: boolean;
}
