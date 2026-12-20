import { beforeEach, describe, expect, it } from 'vitest';
import type { ProjectRepositoryRemote } from '../../../../../projects/contracts/index.js';
import {
  ProjectIssuesNotAvailableError,
  RunProjectNotFoundError,
} from '../../../../domain/errors/run-errors.js';
import { ProjectLookup } from '../../../../domain/entities/project-lookup.js';
import { InMemoryProjectLookupRepository } from '../../../../domain/repositories/__tests__/in-memory-project-lookup-repository.js';
import type { WorkerStatusData } from '../../../../domain/value-objects/worker-status-data.js';
import { FakeProjectRepositories } from '../../../__tests__/fake-project-repositories.js';
import { FakeProjectDirectory } from '../../../ports/__tests__/fake-project-directory.js';
import type { WorkerStatusStore } from '../../../ports/worker-status-store.js';
import { ReadProjectIssuesHandler } from '../handler.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const REMOTE = 'https://github.com/acme/shop.git';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const NOW = new Date('2026-12-04T12:00:00.000Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);

class Statuses implements WorkerStatusStore {
  current: WorkerStatusData | undefined;
  record(status: WorkerStatusData) {
    this.current = status;
  }
  latest() {
    return this.current;
  }
  lastSeen() {
    return undefined;
  }
}

const SUMMARY = { number: 4, title: 'Fix it', labels: ['bug'], updatedAt: '2026-12-01T10:00:00Z' };
const ISSUE = {
  number: 4,
  title: 'Fix it',
  body: 'Details.',
  bodyCut: false,
  url: 'https://github.com/acme/shop/issues/4',
  comments: [
    {
      id: '9',
      author: 'octo',
      createdAt: '2026-12-01T10:00:00.000Z',
      body: 'We decided on A.',
      bodyCut: false,
    },
  ],
  commentsCut: false,
};

describe('ReadProjectIssuesHandler', () => {
  let lookups: InMemoryProjectLookupRepository;
  let statuses: Statuses;
  let remote: ProjectRepositoryRemote;
  let projectDirectory: FakeProjectDirectory;
  let allowFileRemotes: boolean;
  const projectRepositories = new FakeProjectRepositories();
  projectRepositories.remoteFor = () => Promise.resolve(remote);

  const handler = () =>
    new ReadProjectIssuesHandler(
      projectDirectory,
      projectRepositories,
      lookups,
      statuses,
      { now: () => NOW },
      { seconds: 60 },
      { configured: false, allowFileRemotes },
    );
  const list = (search?: string) =>
    handler().execute({ projectId: PROJECT, kind: 'issue_list', ...(search ? { search } : {}) });
  const one = (number: number) => handler().execute({ projectId: PROJECT, kind: 'issue', number });
  const lookup = (patch: Record<string, unknown>) =>
    lookups.lookups.push({
      id: `l-${lookups.lookups.length}`,
      projectId: PROJECT,
      kind: 'issue_list',
      remoteUrl: REMOTE,
      search: null,
      number: null,
      status: 'requested',
      requestedAt: ago(1),
      claimedBy: null,
      claimedAt: null,
      retryAt: null,
      finishedAt: null,
      error: null,
      result: null,
      ...patch,
    });

  beforeEach(() => {
    lookups = new InMemoryProjectLookupRepository();
    statuses = new Statuses();
    statuses.record({
      workerId: WORKER,
      runner: 'cli',
      providers: { claude_code: true, codex: true },
      reportedAt: NOW,
    });
    remote = { status: 'found', remoteUrl: REMOTE };
    projectDirectory = new FakeProjectDirectory();
    allowFileRemotes = false;
  });

  it('records a request on the first read and answers loading, with the Project remote and search', async () => {
    expect(await list('  login ')).toEqual({ state: 'loading' });

    expect(lookups.lookups).toHaveLength(1);
    expect(lookups.lookups[0]).toMatchObject({
      projectId: PROJECT,
      kind: 'issue_list',
      remoteUrl: REMOTE,
      search: 'login',
      number: null,
      status: 'requested',
      requestedAt: NOW,
    });
  });

  it('treats a blank search as none', async () => {
    await list('   ');

    expect(lookups.lookups[0]).toMatchObject({ search: null });
  });

  it('asks about one Issue by its number', async () => {
    expect(await one(7)).toEqual({ state: 'loading' });

    expect(lookups.lookups[0]).toMatchObject({ kind: 'issue', number: 7, search: null });
  });

  it('does not ask again while the request is young, and asks anew when it is old', async () => {
    await list();
    await list();
    expect(lookups.lookups).toHaveLength(1);

    lookups.lookups[0]!.requestedAt = ago(61);
    await list();
    expect(lookups.lookups).toHaveLength(2);
  });

  it('does not show an answer read from another remote, after the Project was reconnected', async () => {
    lookup({
      remoteUrl: 'https://github.com/acme/former.git',
      status: 'done',
      claimedBy: WORKER,
      finishedAt: ago(1),
      result: { kind: 'issue_list', issues: [SUMMARY] },
    });

    expect(await list()).toEqual({ state: 'loading' });
    expect(lookups.lookups).toHaveLength(2);
    expect(lookups.lookups[1]).toMatchObject({ remoteUrl: REMOTE });
  });

  it('asks again on an explicit retry, even within the seconds a failure is shown', async () => {
    lookup({ status: 'failed', claimedBy: WORKER, finishedAt: ago(1), error: 'No.' });

    expect(
      await handler().execute({ projectId: PROJECT, kind: 'issue_list', retry: true }),
    ).toEqual({
      state: 'loading',
    });
    expect(lookups.lookups).toHaveLength(2);
  });

  it('keeps the questions apart: another search, another kind, another number', async () => {
    await list();
    await list('login');
    await one(1);
    await one(2);

    expect(lookups.lookups).toHaveLength(4);
  });

  it('answers ready with the listed Issues for a minute after the worker answered', async () => {
    lookup({
      status: 'done',
      claimedBy: WORKER,
      finishedAt: ago(30),
      result: { kind: 'issue_list', issues: [SUMMARY] },
    });

    expect(await list()).toEqual({ state: 'ready', issues: [SUMMARY] });
    expect(lookups.lookups).toHaveLength(1);

    lookups.lookups[0]!.finishedAt = ago(61);
    expect(await list()).toEqual({ state: 'loading' });
    expect(lookups.lookups).toHaveLength(2);
  });

  it('answers ready with one Issue', async () => {
    lookup({
      kind: 'issue',
      number: 4,
      status: 'done',
      claimedBy: WORKER,
      finishedAt: ago(3),
      result: { kind: 'issue', issue: ISSUE },
    });

    expect(await one(4)).toEqual({ state: 'ready', issue: ISSUE });
  });

  it('answers failed with the worker reason, and asks again after a few seconds', async () => {
    lookup({
      status: 'failed',
      claimedBy: WORKER,
      finishedAt: ago(2),
      error: 'GitHub answered 403.',
    });

    expect(await list()).toEqual({ state: 'failed', reason: 'GitHub answered 403.' });
    expect(lookups.lookups).toHaveLength(1);

    lookups.lookups[0]!.finishedAt = ago(6);
    expect(await list()).toEqual({ state: 'loading' });
    expect(lookups.lookups).toHaveLength(2);
  });

  it('answers failed with the reason while a rate-limited request waits for its retry', async () => {
    lookup({
      requestedAt: ago(500),
      retryAt: new Date(NOW.getTime() + 30_000),
      error: 'GitHub asked to wait.',
    });

    expect(await list()).toEqual({ state: 'failed', reason: 'GitHub asked to wait.' });
    expect(lookups.lookups).toHaveLength(1);
  });

  it('answers failed, and records nothing, when no agent worker is connected', async () => {
    statuses.current = undefined;

    const answer = await list();

    expect(answer).toMatchObject({ state: 'failed' });
    expect((answer as { reason: string }).reason).toMatch(/agent worker/i);
    expect(lookups.lookups).toHaveLength(0);
  });

  it('counts a worker that reported longer ago than the lease as not connected', async () => {
    statuses.record({
      workerId: WORKER,
      runner: 'cli',
      providers: { claude_code: true, codex: true },
      reportedAt: ago(61),
    });

    expect(await list()).toMatchObject({ state: 'failed' });
  });

  it('refuses an unknown project, a Project without a repository, and one not on GitHub', async () => {
    remote = { status: 'project_not_found' };
    await expect(list()).rejects.toBeInstanceOf(RunProjectNotFoundError);
    projectDirectory.kind = null;
    remote = { status: 'found', remoteUrl: REMOTE };
    await expect(list()).rejects.toBeInstanceOf(RunProjectNotFoundError);
    projectDirectory.kind = 'code';

    remote = { status: 'no_repository' };
    await expect(list()).rejects.toMatchObject({ reason: 'no_repository' });

    for (const remoteUrl of [
      'https://gitlab.com/acme/shop.git',
      'git@bitbucket.org:acme/shop.git',
      'https://github.com.evil.test/acme/shop.git',
      'file:///tmp/acme/shop.git',
    ]) {
      remote = { status: 'found', remoteUrl };
      await expect(list()).rejects.toBeInstanceOf(ProjectIssuesNotAvailableError);
      await expect(one(1)).rejects.toMatchObject({ reason: 'not_github' });
    }
    expect(lookups.lookups).toHaveLength(0);
  });

  it('counts a fixture remote as GitHub only where the setting allows it', async () => {
    remote = { status: 'found', remoteUrl: 'file:///tmp/acme/shop.git' };
    allowFileRemotes = true;

    expect(await list()).toEqual({ state: 'loading' });
  });

  it('refuses the definitions Repository', async () => {
    projectDirectory.kind = 'definitions';

    await expect(list()).rejects.toMatchObject({ reason: 'definitions' });
  });

  it('is not misled by an answered lookup of another Project', async () => {
    lookup({
      projectId: '00000000-0000-4000-8000-000000000000',
      status: 'done',
      finishedAt: ago(1),
      result: { kind: 'issue_list', issues: [SUMMARY] },
    });

    expect(await list()).toEqual({ state: 'loading' });
  });

  it('keeps a ProjectLookup entity out of the answer', async () => {
    lookup({
      status: 'done',
      claimedBy: WORKER,
      finishedAt: ago(1),
      result: { kind: 'issue_list', issues: [SUMMARY] },
    });

    expect(await list()).not.toBeInstanceOf(ProjectLookup);
  });
});
