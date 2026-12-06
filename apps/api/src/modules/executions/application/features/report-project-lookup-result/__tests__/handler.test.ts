import { beforeEach, describe, expect, it } from 'vitest';
import {
  LookupKindMismatchError,
  LookupNotFoundError,
  LookupNotHeldError,
} from '../../../../domain/errors/lookup-errors.js';
import { ProjectLookup } from '../../../../domain/entities/project-lookup.js';
import { InMemoryProjectLookupRepository } from '../../../../domain/repositories/__tests__/in-memory-project-lookup-repository.js';
import { ReportProjectLookupResultHandler } from '../handler.js';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const OTHER = '7a2d3b5f-0c8e-4d4b-9f32-1e6a7b8c9d0e';
const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const REMOTE = 'https://github.com/acme/shop.git';
const TOKEN = `ghp_${'a1B2'.repeat(9)}`;

const SUMMARY = { number: 4, title: 'Fix it', labels: ['bug'], updatedAt: '2026-12-01T10:00:00Z' };
const ISSUE = {
  number: 4,
  title: 'Fix it',
  body: 'Details.',
  bodyCut: false,
  url: 'https://github.com/acme/shop/issues/4',
  comments: [],
  commentsCut: false,
};

describe('ReportProjectLookupResultHandler', () => {
  let lookups: InMemoryProjectLookupRepository;
  let handler: ReportProjectLookupResultHandler;
  let allowFileRemotes: boolean;

  const claimed = async (patch: { kind: 'issue_list' | 'issue'; remoteUrl?: string }) => {
    await lookups.add(
      ProjectLookup.request({
        id: 'l-1',
        projectId: PROJECT,
        kind: patch.kind,
        remoteUrl: patch.remoteUrl ?? REMOTE,
        ...(patch.kind === 'issue' ? { number: 4 } : {}),
        now: NOW,
      }),
    );
    Object.assign(lookups.lookups[0]!, { status: 'claimed', claimedBy: WORKER, claimedAt: NOW });
  };

  beforeEach(() => {
    lookups = new InMemoryProjectLookupRepository();
    allowFileRemotes = false;
    handler = new ReportProjectLookupResultHandler(
      lookups,
      { now: () => NOW },
      {
        get configured() {
          return false;
        },
        get allowFileRemotes() {
          return allowFileRemotes;
        },
      },
    );
  });

  it('stores the listed Issues the worker answered, and finishes the lookup', async () => {
    await claimed({ kind: 'issue_list' });

    await handler.execute({
      lookupId: 'l-1',
      answer: { ok: true, workerId: WORKER, kind: 'issue_list', result: { issues: [SUMMARY] } },
    });

    expect(lookups.lookups[0]).toMatchObject({
      status: 'done',
      finishedAt: NOW,
      result: { kind: 'issue_list', issues: [SUMMARY] },
    });
  });

  it('redacts the title, the labels and the text before storing them', async () => {
    await claimed({ kind: 'issue_list' });
    await handler.execute({
      lookupId: 'l-1',
      answer: {
        ok: true,
        workerId: WORKER,
        kind: 'issue_list',
        result: { issues: [{ ...SUMMARY, title: `Rotate ${TOKEN}`, labels: [TOKEN] }] },
      },
    });
    expect(JSON.stringify(lookups.lookups[0]!.result)).not.toContain(TOKEN);
  });

  it('stores one Issue, fitted to the Task and redacted', async () => {
    await claimed({ kind: 'issue' });

    await handler.execute({
      lookupId: 'l-1',
      answer: {
        ok: true,
        workerId: WORKER,
        kind: 'issue',
        result: { ...ISSUE, body: `Key ${TOKEN}\r\nmore` },
      },
    });

    const stored = lookups.lookups[0]!;
    expect(stored.status).toBe('done');
    expect(JSON.stringify(stored.result)).not.toContain(TOKEN);
    expect(stored.result).toMatchObject({ kind: 'issue', issue: { number: 4, title: 'Fix it' } });
    expect(JSON.stringify(stored.result)).not.toContain('\\r');
  });

  it('stores the comments of the Issue redacted and bounded, and the reason when they failed', async () => {
    await claimed({ kind: 'issue' });
    await handler.execute({
      lookupId: 'l-1',
      answer: {
        ok: true,
        workerId: WORKER,
        kind: 'issue',
        result: {
          ...ISSUE,
          comments: [
            {
              id: '9',
              author: 'octo',
              createdAt: '2026-12-01T10:00:00.000Z',
              body: `Key ${TOKEN}\u0000`,
              bodyCut: false,
            },
          ],
        },
      },
    });

    const stored = lookups.lookups[0]!;
    expect(JSON.stringify(stored.result)).not.toContain(TOKEN);
    expect(stored.result).toMatchObject({
      kind: 'issue',
      issue: { comments: [{ id: '9', author: 'octo' }], commentsCut: false },
    });

    lookups.lookups.length = 0;
    await claimed({ kind: 'issue' });
    await handler.execute({
      lookupId: 'l-1',
      answer: {
        ok: true,
        workerId: WORKER,
        kind: 'issue',
        result: { ...ISSUE, commentsFailed: { reason: `GitHub said ${TOKEN}` } },
      },
    });
    expect(JSON.stringify(lookups.lookups[0]!.result)).not.toContain(TOKEN);
    expect(lookups.lookups[0]!.result).toMatchObject({
      issue: { comments: [], commentsFailed: { reason: expect.any(String) } },
    });
  });

  it('fails the lookup when the link is not the Issue page of its repository', async () => {
    await claimed({ kind: 'issue' });

    await handler.execute({
      lookupId: 'l-1',
      answer: {
        ok: true,
        workerId: WORKER,
        kind: 'issue',
        result: { ...ISSUE, url: 'https://github.com/other/repo/issues/4' },
      },
    });

    expect(lookups.lookups[0]).toMatchObject({ status: 'failed', result: null });
    expect(lookups.lookups[0]!.error).toMatch(/not an Issue of this repository/);
  });

  it('fails the lookup when the answer is another Issue than the one asked for', async () => {
    await claimed({ kind: 'issue' });

    await handler.execute({
      lookupId: 'l-1',
      answer: {
        ok: true,
        workerId: WORKER,
        kind: 'issue',
        result: { ...ISSUE, number: 13, url: 'https://github.com/acme/shop/issues/13' },
      },
    });

    expect(lookups.lookups[0]).toMatchObject({ status: 'failed', result: null });
  });

  it('fails the lookup when the link is not on github.com', async () => {
    await claimed({ kind: 'issue' });

    await handler.execute({
      lookupId: 'l-1',
      answer: {
        ok: true,
        workerId: WORKER,
        kind: 'issue',
        result: { ...ISSUE, url: 'https://evil.example.test/acme/shop/issues/4' },
      },
    });

    expect(lookups.lookups[0]).toMatchObject({ status: 'failed', result: null });
  });

  it('records a failure with the redacted reason, and a rate limit as a retry', async () => {
    await claimed({ kind: 'issue_list' });
    await handler.execute({
      lookupId: 'l-1',
      answer: { ok: false, workerId: WORKER, code: 'failed', error: `No ${TOKEN} permission.` },
    });
    expect(lookups.lookups[0]).toMatchObject({ status: 'failed' });
    expect(lookups.lookups[0]!.error).not.toContain(TOKEN);

    lookups.lookups.length = 0;
    await claimed({ kind: 'issue_list' });
    await handler.execute({
      lookupId: 'l-1',
      answer: {
        ok: false,
        workerId: WORKER,
        code: 'rate_limited',
        error: 'Wait.',
        retryAfterSeconds: 90,
      },
    });
    expect(lookups.lookups[0]).toMatchObject({
      status: 'requested',
      claimedBy: null,
      retryAt: new Date(NOW.getTime() + 90_000),
    });
  });

  it('refuses an answer of another kind, from another worker, and for an unknown lookup', async () => {
    await claimed({ kind: 'issue_list' });

    await expect(
      handler.execute({
        lookupId: 'l-1',
        answer: { ok: true, workerId: WORKER, kind: 'issue', result: ISSUE },
      }),
    ).rejects.toBeInstanceOf(LookupKindMismatchError);
    await expect(
      handler.execute({
        lookupId: 'l-1',
        answer: { ok: true, workerId: OTHER, kind: 'issue_list', result: { issues: [] } },
      }),
    ).rejects.toBeInstanceOf(LookupNotHeldError);
    await expect(
      handler.execute({
        lookupId: 'nope',
        answer: { ok: true, workerId: WORKER, kind: 'issue_list', result: { issues: [] } },
      }),
    ).rejects.toBeInstanceOf(LookupNotFoundError);
    expect(lookups.lookups[0]).toMatchObject({ status: 'claimed' });
  });

  it('takes a re-sent answer for the same: nothing changes', async () => {
    await claimed({ kind: 'issue_list' });
    const answer = {
      ok: true as const,
      workerId: WORKER,
      kind: 'issue_list' as const,
      result: { issues: [SUMMARY] },
    };
    await handler.execute({ lookupId: 'l-1', answer });
    const first = { ...lookups.lookups[0]! };

    await handler.execute({ lookupId: 'l-1', answer });

    expect(lookups.lookups[0]).toEqual(first);
  });
});
