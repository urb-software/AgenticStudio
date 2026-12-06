import { describe, expect, it } from 'vitest';
import { GitHubRepository } from '../git-hub-repository.js';
import { IssueDetails } from '../issue-details.js';
import { LogRedaction } from '../log-redaction.js';
import { TASK_MAX_LENGTH } from '../task.js';

const repository = GitHubRepository.fromRemote('https://github.com/acme/shop.git', {
  allowFileRemotes: false,
})!;
const raw = {
  number: 12,
  title: 'Fix the login',
  body: 'It breaks.',
  bodyCut: false,
  url: 'https://github.com/acme/shop/issues/12',
  comments: [],
  commentsCut: false,
};
const comment = (id: number, patch: object = {}) => ({
  id: String(id),
  author: 'octo',
  createdAt: '2026-12-01T10:00:00.000Z',
  body: `Comment ${id}`,
  bodyCut: false,
  ...patch,
});

describe('IssueDetails', () => {
  it('keeps an Issue of the repository, and fills the Task with the title, a blank line and the text', () => {
    const issue = IssueDetails.load(raw, repository, LogRedaction.NONE)!;

    expect(issue.data).toEqual(raw);
    expect(issue.task).toBe('Fix the login\n\nIt breaks.');
  });

  it('fills the Task with the title alone when there is no text', () => {
    const issue = IssueDetails.load({ ...raw, body: ' \n' }, repository, LogRedaction.NONE)!;

    expect(issue.task).toBe('Fix the login');
  });

  it('refuses a link that is not the Issue page of this repository', () => {
    for (const url of [
      'https://github.com/other/shop/issues/12',
      'https://github.com/acme/shop/issues/13',
      'https://github.com/acme/shop/pull/12',
      'https://github.com/acme/shop/issues/12/extra',
      'https://u:p@github.com/acme/shop/issues/12',
      'http://github.com/acme/shop/issues/12',
      'https://evil.example.test/acme/shop/issues/12',
      'https://github.com:8443/acme/shop/issues/12',
      'javascript:alert(1)',
      'not a url',
    ]) {
      expect(IssueDetails.load({ ...raw, url }, repository, LogRedaction.NONE)).toBeNull();
    }
  });

  it('accepts the other spelling of the repository name', () => {
    const issue = IssueDetails.load(
      { ...raw, url: 'https://github.com/ACME/Shop/issues/12' },
      repository,
      LogRedaction.NONE,
    );

    expect(issue).not.toBeNull();
  });

  it('cuts the text so that title, blank line and text fit the Task, and says so', () => {
    const issue = IssueDetails.load(
      { ...raw, body: 'x'.repeat(TASK_MAX_LENGTH) },
      repository,
      LogRedaction.NONE,
    )!;

    expect(issue.task.length).toBeLessThanOrEqual(TASK_MAX_LENGTH);
    expect(issue.data.bodyCut).toBe(true);
  });

  it('keeps the worker saying it cut the text', () => {
    expect(
      IssueDetails.load({ ...raw, bodyCut: true }, repository, LogRedaction.NONE)!.data.bodyCut,
    ).toBe(true);
  });

  it('cuts a long title, and refuses one that redaction or cleaning leaves empty', () => {
    const long = IssueDetails.load(
      { ...raw, title: 'T'.repeat(500) },
      repository,
      LogRedaction.NONE,
    )!;
    expect(long.data.title).toHaveLength(256);
    expect(
      IssueDetails.load({ ...raw, title: '\u0000\u0001 ' }, repository, LogRedaction.NONE),
    ).toBeNull();
  });

  it('masks a token in the title and the text', () => {
    const token = `ghp_${'a1B2'.repeat(9)}`;
    const issue = IssueDetails.load(
      { ...raw, title: `Rotate ${token}`, body: `Old: ${token}` },
      repository,
      LogRedaction.NONE,
    )!;

    expect(JSON.stringify(issue.data)).not.toContain(token);
  });

  describe('the comments', () => {
    const load = (comments: object[], patch: object = {}) =>
      IssueDetails.load({ ...raw, comments, ...patch } as never, repository, LogRedaction.NONE)!
        .data;

    it('keeps them in the order the worker gave', () => {
      expect(load([comment(1), comment(2)]).comments.map((entry) => entry.id)).toEqual(['1', '2']);
    });

    it('masks a token in a comment and refuses to show a login that redaction would change', () => {
      const token = `ghp_${'a1B2'.repeat(9)}`;

      const [only] = load([comment(1, { body: `Old: ${token}`, author: token })]).comments;

      expect(JSON.stringify(only)).not.toContain(token);
      expect(only!.author).toBe('unknown');
    });

    it('removes control characters, keeping line breaks and tabs', () => {
      expect(load([comment(1, { body: 'a\u0000b\r\nc\td\u001Be' })]).comments[0]!.body).toBe(
        'ab\nc\tde',
      );
    });

    it('cuts a text again to 8 KiB after redaction, at a line when one is near, and says so', () => {
      const line = `${'x'.repeat(99)}\n`;
      const [only] = load([comment(1, { body: line.repeat(200) })]).comments;

      expect(only!.bodyCut).toBe(true);
      expect(Buffer.byteLength(only!.body, 'utf8')).toBeLessThanOrEqual(8 * 1024);
      expect(only!.body.split('\n').every((kept) => kept.length === 99)).toBe(true);
    });

    it('keeps a cut the worker reported, and cuts at a character boundary', () => {
      expect(load([comment(1, { bodyCut: true })]).comments[0]!.bodyCut).toBe(true);
      const [wide] = load([comment(1, { body: '\u{1F600}'.repeat(5000) })]).comments;
      expect(wide!.bodyCut).toBe(true);
      expect(wide!.body).not.toContain('�');
    });

    it('keeps the newest hundred, counts an id once and says comments were left out', () => {
      const many = Array.from({ length: 130 }, (_, index) => comment(index + 1));

      const data = load([...many, comment(130)]);

      expect(data.comments).toHaveLength(100);
      expect(data.comments[0]!.id).toBe('31');
      expect(data.commentsCut).toBe(true);
    });

    it('keeps the worker saying comments were left out', () => {
      expect(load([], { commentsCut: true }).commentsCut).toBe(true);
      expect(load([comment(1)]).commentsCut).toBe(false);
    });

    it('answers no comments with a redacted, bounded reason when they could not be read', () => {
      const token = `ghp_${'a1B2'.repeat(9)}`;

      const data = load([comment(1)], {
        commentsFailed: { reason: `Failed ${token} ${'y'.repeat(600)}` },
      });

      expect(data.comments).toEqual([]);
      expect(data.commentsFailed!.reason.length).toBeLessThanOrEqual(500);
      expect(data.commentsFailed!.reason).not.toContain(token);
    });

    it('leaves commentsFailed out when the read worked', () => {
      expect('commentsFailed' in load([comment(1)])).toBe(false);
    });
  });
});
