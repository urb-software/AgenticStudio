import { type ProjectLookupPayload, TASK_MAX_LENGTH } from '@agentic-studio/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { type IssueReader, type IssueReport, PullRequestFailedError } from '../github.js';
import { type LookupApi, PullRequestLookups } from '../pull-request-lookups.js';

// Reading a Project's Issues for a claimed lookup, against a recording fake of the reader.

const LOOKUP_ID = 'c4d5e6f7-a8b9-4c0d-8e1f-2a3b4c5d6e7f';
const PROJECT_ID = '3a5c7e9b-2d4f-4a6c-8e0b-1d3f5a7c9e2b';
const abort = new AbortController().signal;

const lookup = (overrides: Partial<ProjectLookupPayload> = {}): ProjectLookupPayload => ({
  id: LOOKUP_ID,
  kind: 'issue_list',
  projectId: PROJECT_ID,
  repository: { remoteUrl: 'https://github.com/acme/shop.git' },
  ...overrides,
});

const report = (number: number, patch: Partial<IssueReport> = {}): IssueReport => ({
  number,
  title: `Issue ${number}`,
  labels: ['bug'],
  updatedAt: '2026-12-01T10:00:00Z',
  body: `Text of ${number}`,
  url: `https://github.com/acme/shop/issues/${number}`,
  isPullRequest: false,
  ...patch,
});

class FakeIssues implements IssueReader {
  readonly calls: string[] = [];
  listing: IssueReport[] | Error = [];
  single: IssueReport | Error = report(7);

  async openIssues(
    repository: { owner: string; repo: string },
    search: string | undefined,
    limit: number,
  ): Promise<IssueReport[]> {
    this.calls.push(
      `list ${repository.owner}/${repository.repo} search=${search ?? ''} limit=${limit}`,
    );
    if (this.listing instanceof Error) throw this.listing;
    return this.listing;
  }

  async issue(repository: { owner: string; repo: string }, number: number): Promise<IssueReport> {
    this.calls.push(`issue ${repository.owner}/${repository.repo}#${number}`);
    if (this.single instanceof Error) throw this.single;
    return this.single;
  }
}

describe('Issue lookups', () => {
  let reader: FakeIssues;
  let queue: ProjectLookupPayload[];
  let reported: [string, unknown][];
  let errors: string[];
  let token: string | undefined;
  let allowFileRemotes: boolean;

  const api: LookupApi = {
    claimLookups: async () => queue.splice(0),
    reportLookup: async (id, answer) => {
      reported.push([id, answer]);
    },
  };
  async function answerOf(overrides: Partial<ProjectLookupPayload> = {}) {
    queue.push(lookup(overrides));
    await new PullRequestLookups({
      api,
      github: { ...(token ? { token } : {}), apiUrl: 'https://api.example.test' },
      allowFileRemotes,
      issueReader: () => reader,
      logger: { info: () => undefined, error: (message) => errors.push(message) },
    }).serve(abort);
    return reported.at(-1)?.[1] as Record<string, unknown> | undefined;
  }

  beforeEach(() => {
    reader = new FakeIssues();
    queue = [];
    reported = [];
    errors = [];
    token = 'test-token-value';
    allowFileRemotes = false;
  });

  describe('the list', () => {
    it('answers the open Issues the reader listed, with number, title, labels and time', async () => {
      reader.listing = [report(5), report(3, { labels: ['a', 'b'] })];

      const answer = await answerOf();

      expect(answer).toEqual({
        ok: true,
        kind: 'issue_list',
        result: {
          issues: [
            { number: 5, title: 'Issue 5', labels: ['bug'], updatedAt: '2026-12-01T10:00:00Z' },
            { number: 3, title: 'Issue 3', labels: ['a', 'b'], updatedAt: '2026-12-01T10:00:00Z' },
          ],
        },
      });
      expect(reported[0]![0]).toBe(LOOKUP_ID);
    });

    it('leaves pull requests out, even when the reader let one through', async () => {
      reader.listing = [report(5), report(4, { isPullRequest: true }), report(3)];

      const answer = await answerOf();

      expect(
        (answer!.result as { issues: { number: number }[] }).issues.map((i) => i.number),
      ).toEqual([5, 3]);
    });

    it('asks for at most fifty, and hands the search text to the reader as text, not as a query', async () => {
      await answerOf({ search: 'login repo:other/private' });

      expect(reader.calls).toEqual(['list acme/shop search=login repo:other/private limit=50']);
    });

    it('cuts a title to 256 characters and the labels to twenty of fifty characters', async () => {
      reader.listing = [
        report(5, {
          title: `${'T'.repeat(300)}`,
          labels: [...Array.from({ length: 30 }, (_, i) => `${'L'.repeat(80)}${i}`), ''],
        }),
      ];

      const issue = (
        (await answerOf())!.result as {
          issues: { title: string; labels: string[] }[];
        }
      ).issues[0]!;

      expect(issue.title).toHaveLength(256);
      expect(issue.labels).toHaveLength(20);
      expect(issue.labels.every((label) => label.length === 50)).toBe(true);
    });

    it('gives an Issue without a title one named by its number', async () => {
      reader.listing = [report(5, { title: '   ' })];

      expect(((await answerOf())!.result as { issues: { title: string }[] }).issues[0]!.title).toBe(
        'Issue #5',
      );
    });
  });

  describe('one Issue', () => {
    it('answers the number, title, text, link and whether the text was cut', async () => {
      reader.single = report(7, { title: 'Fix it', body: 'Line one\nLine two' });

      const answer = await answerOf({ kind: 'issue', number: 7 });

      expect(answer).toEqual({
        ok: true,
        kind: 'issue',
        result: {
          number: 7,
          title: 'Fix it',
          body: 'Line one\nLine two',
          bodyCut: false,
          url: 'https://github.com/acme/shop/issues/7',
        },
      });
      expect(reader.calls).toEqual(['issue acme/shop#7']);
    });

    it('cuts the text so that the title, a blank line and the text fit the Task, at a line', async () => {
      const line = `${'x'.repeat(99)}\n`;
      reader.single = report(7, { title: 'Fix it', body: line.repeat(300) });

      const result = (await answerOf({ kind: 'issue', number: 7 }))!.result as {
        title: string;
        body: string;
        bodyCut: boolean;
      };

      expect(result.bodyCut).toBe(true);
      expect(result.title.length + 2 + result.body.length).toBeLessThanOrEqual(TASK_MAX_LENGTH);
      expect(result.body.endsWith('x')).toBe(true);
      expect(result.body.split('\n').every((kept) => kept.length === 99)).toBe(true);
    });

    it('cuts a long text without a line break, never inside a surrogate pair', async () => {
      reader.single = report(7, { title: 'Fix it', body: '\u{1F600}'.repeat(TASK_MAX_LENGTH) });

      const result = (await answerOf({ kind: 'issue', number: 7 }))!.result as {
        body: string;
        bodyCut: boolean;
      };

      expect(result.bodyCut).toBe(true);
      expect(result.body.length).toBeLessThanOrEqual(TASK_MAX_LENGTH - 'Fix it'.length - 2);
      expect(result.body.length % 2).toBe(0);
    });

    it('refuses a pull request, saying so', async () => {
      reader.single = report(8, { isPullRequest: true });

      const answer = await answerOf({ kind: 'issue', number: 8 });

      expect(answer).toMatchObject({ ok: false, code: 'failed' });
      expect(answer!.error).toMatch(/#8 is a pull request/);
    });

    it('says that an Issue was not found, in its own words', async () => {
      reader.single = new PullRequestFailedError(
        'Reading the Issues failed: GitHub answered 404.',
        404,
      );

      const answer = await answerOf({ kind: 'issue', number: 99 });

      expect(answer).toMatchObject({ ok: false, code: 'failed' });
      expect(answer!.error).toBe('Issue #99 was not found in acme/shop.');
    });

    it('refuses an answer whose link is not the Issue page of the repository', async () => {
      for (const url of [
        'https://github.com/other/repo/issues/7',
        'https://github.com/acme/shop/issues/8',
        'https://github.com/acme/shop/pull/7',
        'not a url',
      ]) {
        reader.single = report(7, { url });

        const answer = await answerOf({ kind: 'issue', number: 7 });

        expect(answer).toMatchObject({ ok: false, code: 'scope_mismatch' });
      }
    });
  });

  describe('refusals', () => {
    it('reads only the repository the lookup names', async () => {
      await answerOf({ repository: { remoteUrl: 'git@github.com:acme/other.git' } });
      await answerOf({
        kind: 'issue',
        number: 3,
        repository: { remoteUrl: 'ssh://git@github.com/acme/third.git' },
      });

      expect(reader.calls).toEqual(['list acme/other search= limit=50', 'issue acme/third#3']);
    });

    it('refuses a repository that is not on GitHub, and reads nothing', async () => {
      const answer = await answerOf({
        repository: { remoteUrl: 'https://gitlab.com/acme/shop.git' },
      });

      expect(answer).toMatchObject({ ok: false, code: 'scope_mismatch' });
      expect(reader.calls).toEqual([]);
    });

    it('takes a fixture remote for GitHub only where the worker allows it', async () => {
      const fixture = { repository: { remoteUrl: 'file:///tmp/fixtures/acme/shop.git' } };

      expect(await answerOf(fixture)).toMatchObject({ ok: false, code: 'scope_mismatch' });
      allowFileRemotes = true;
      expect(await answerOf(fixture)).toMatchObject({ ok: true });
    });

    it('fails with what to set when the Agent account has no token', async () => {
      token = undefined;

      const answer = await answerOf();

      expect(answer).toMatchObject({ ok: false, code: 'failed' });
      expect(answer!.error).toMatch(/STUDIO_AGENT_GITHUB_TOKEN/);
      expect(reader.calls).toEqual([]);
    });

    it('says no permission in the words of the reader, and asks for a retry after a rate limit', async () => {
      reader.listing = new PullRequestFailedError(
        'Reading the Issues failed: GitHub answered 403. Check that the Agent account can read Issues in acme/shop.',
        403,
      );
      expect(await answerOf()).toMatchObject({
        ok: false,
        code: 'failed',
        error: expect.stringMatching(/GitHub answered 403/),
      });

      reader.listing = new PullRequestFailedError('limit', 429, 90);
      const limited = await answerOf();
      expect(limited).toMatchObject({ ok: false, code: 'rate_limited', retryAfterSeconds: 90 });
      expect(limited!.error).toMatch(/Issues are read again/);
    });

    it('does not tell what went wrong inside, and logs it for the operator of the worker', async () => {
      reader.listing = new Error('socket hang up with secret-value');

      const answer = await answerOf();

      expect(answer).toMatchObject({ ok: false, code: 'failed' });
      expect(JSON.stringify(answer)).not.toContain('secret-value');
      expect(errors.join('\n')).toContain(`project ${PROJECT_ID}`);
    });
  });
});
