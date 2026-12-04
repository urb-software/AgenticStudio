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
};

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
});
