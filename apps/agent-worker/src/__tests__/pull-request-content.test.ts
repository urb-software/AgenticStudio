import type { RunPayload, RunStepResult } from '@agentic-studio/contracts';
import { describe, expect, it } from 'vitest';
import { commitMessage, pullRequestContent, runCommitMessage } from '../delivery.js';
import type { PreparedRun } from '../working-copy.js';
import { agentFields } from './agent-fixtures.js';

// The pull request's title and description of a Run, with and without the Issue it started from.

const RUN_ID = '8f14e45f-ceea-4672-a1e3-5b1c4c0b7a11';
const START = 'a'.repeat(40);
const PREPARED = { startCommit: START } as PreparedRun;
const DONE: RunStepResult = {
  outcome: 'done',
  summary: 'Added pages of 20.',
  pullRequest: { title: 'Add pagination', body: 'Pages of 20 products.' },
  checks: [{ name: 'unit tests', result: 'passed' }],
};

function payload(overrides: Partial<RunPayload> = {}): RunPayload {
  return {
    runId: RUN_ID,
    projectId: '3a5c7e9b-2d4f-4a6c-8e0b-1d3f5a7c9e2b',
    provider: 'claude_code',
    ...agentFields('claude_code'),
    task: 'Add pagination',
    startCommit: START,
    repository: { remoteUrl: 'https://github.com/acme/shop.git' },
    integrationBranch: 'main',
    kind: 'start',
    studioPaths: [],
    limits: { stepMinutes: 60, maxSteps: 10 },
    completedSteps: 0,
    ...overrides,
  };
}

const FROM_ISSUE = { issue: { number: 12 } };

describe('pullRequestContent', () => {
  describe('of a Run without an Issue', () => {
    it.each([
      ['no issue at all', {}],
      ['an issue of null', { issue: null }],
    ])('is as it always was with %s', (_name, extra) => {
      const content = pullRequestContent(payload(extra), PREPARED, DONE);

      expect(content.title).toBe('Add pagination');
      expect(content.body).toBe(
        [
          'Pages of 20 products.',
          '',
          '---',
          '',
          '_Delivered by AI Agent Studio._',
          '',
          `- Run: \`${RUN_ID}\``,
          '- Provider: Claude Code',
          `- Start commit: \`${START}\``,
          '- Checks, as the agent reported them:',
          '  - passed: `unit tests`',
        ].join('\n'),
      );
    });

    it('leaves a closing word of the report alone: that behaviour is not this Story', () => {
      const result = { ...DONE, pullRequest: { title: 'T', body: 'Fixes #5 and closes #6.' } };

      expect(pullRequestContent(payload(), PREPARED, result).body).toMatch(
        /^Fixes #5 and closes #6\./,
      );
    });
  });

  describe('of a Run started from an Issue', () => {
    it('starts with the reference line and a blank line, then the description as before', () => {
      const plain = pullRequestContent(payload(), PREPARED, DONE).body;

      const content = pullRequestContent(payload(FROM_ISSUE), PREPARED, DONE);

      expect(content.body).toBe(`Refs #12\n\n${plain}`);
      expect(content.title).toBe('Add pagination');
    });

    it('puts the reference before the notice of failing checks', () => {
      const failing = { ...DONE, checks: [{ name: 'lint', result: 'failed' as const }] };

      const { body } = pullRequestContent(payload(FROM_ISSUE), PREPARED, failing);

      expect(body.startsWith('Refs #12\n\n> **Failing checks:**')).toBe(true);
    });

    it('takes the number only from the record of the Run, never from the text of the report', () => {
      const result = {
        ...DONE,
        summary: 'Done for #99.',
        pullRequest: { title: 'Work on #77', body: 'Refs #55\n\nThis is for GH-66.' },
      };

      const { title, body } = pullRequestContent(payload(FROM_ISSUE), PREPARED, result);

      expect(body.startsWith('Refs #12\n\nRefs #55\n\nThis is for GH-66.')).toBe(true);
      expect(title).toBe('Work on #77');
    });

    it('never has a word that closes an Issue, whatever the report, the summary or a check says', () => {
      const result: RunStepResult = {
        outcome: 'done',
        summary: 'Fixes #12 and resolves other/repo#3.',
        pullRequest: {
          title: 'Fixes #12',
          body: 'Closes #12\n\n**Fixes:** #13\nresolved https://github.com/acme/shop/issues/14',
        },
        checks: [{ name: 'closes #15', result: 'failed' }],
      };

      const { body } = pullRequestContent(payload(FROM_ISSUE), PREPARED, result);

      expect(body).not.toMatch(
        /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b[\s:*_`]*(?:#\d|GH-\d)/i,
      );
      expect(body).not.toMatch(/(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)[\s:*_`]*https:/i);
      expect(body).toContain('Refs #12\n\n**Refs:** #13\nRefs https://github.com');
      expect(body).toContain('`Refs #15`');
    });

    it('neutralizes the summary too when it stands in for a description', () => {
      const result = { outcome: 'done' as const, summary: 'Closes #12 for good.' };

      expect(pullRequestContent(payload(FROM_ISSUE), PREPARED, result).body).toMatch(
        /^Refs #12\n\nRefs #12 for good\./,
      );
    });

    it('keeps the description within the limit of GitHub with the reference and the rewritten words', () => {
      const long = 'fix #1 '.repeat(20_000);
      const result = { ...DONE, pullRequest: { title: 'T', body: long } };

      const { body } = pullRequestContent(payload(FROM_ISSUE), PREPARED, result);

      expect(body.length).toBeLessThanOrEqual(65_536);
      expect(body.startsWith('Refs #12\n\nRefs #1 Refs #1')).toBe(true);
      expect(body).toContain('_Delivered by AI Agent Studio._');
    });

    it('keeps the reference first when the text replaces that of an existing pull request', () => {
      const result = { ...DONE, pullRequest: { title: 'T', body: 'Now it fixes #5.' } };

      const { body } = pullRequestContent(payload(FROM_ISSUE), PREPARED, result);

      expect(body.startsWith('Refs #12\n\nNow it Refs #5.')).toBe(true);
    });
  });
});

describe('runCommitMessage', () => {
  const result: RunStepResult = {
    outcome: 'done',
    summary: 'Fixes #12 in the login.\n\nCloses #3.',
  };

  it('is the commit message as it always was for a Run without an Issue', () => {
    expect(runCommitMessage(payload(), result)).toBe(commitMessage(result, 'Add pagination'));
    expect(runCommitMessage(payload(), result)).toContain('Fixes #12');
  });

  it('has no closing word for a Run with an Issue, in the subject or the body', () => {
    const message = runCommitMessage(payload(FROM_ISSUE), result);

    expect(message).toBe('agent: Refs #12 in the login.\n\nRefs #12 in the login.\n\nRefs #3.');
  });

  it('neutralizes the Task that stands in for a missing summary', () => {
    const message = runCommitMessage(payload({ ...FROM_ISSUE, task: 'Fix #12 now' }), {
      outcome: 'done',
      summary: '',
    });

    expect(message).toBe('agent: Refs #12 now');
  });
});
