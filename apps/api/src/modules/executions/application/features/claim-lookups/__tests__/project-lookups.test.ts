import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryProjectLookupRepository } from '../../../../domain/repositories/__tests__/in-memory-project-lookup-repository.js';
import { InMemoryRunLookupRepository } from '../../../../domain/repositories/__tests__/in-memory-run-lookup-repository.js';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { ProjectLookup } from '../../../../domain/entities/project-lookup.js';
import { FakeProjectDirectory } from '../../../ports/__tests__/fake-project-directory.js';
import { ClaimLookupsHandler } from '../handler.js';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const DEFINITIONS = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const REMOTE = 'https://github.com/acme/shop.git';

describe('ClaimLookupsHandler for Project lookups', () => {
  let projectLookups: InMemoryProjectLookupRepository;
  let projectDirectory: FakeProjectDirectory;
  let claims: ClaimLookupsHandler;

  const request = (id: string, projectId = PROJECT, at = NOW) =>
    projectLookups.add(
      ProjectLookup.request({
        id,
        projectId,
        kind: 'issue_list',
        remoteUrl: REMOTE,
        search: 'login',
        now: at,
      }),
    );

  beforeEach(() => {
    projectLookups = new InMemoryProjectLookupRepository();
    projectDirectory = new FakeProjectDirectory();
    claims = new ClaimLookupsHandler(
      projectDirectory,
      new InMemoryRunLookupRepository(new InMemoryRunRepository()),
      projectLookups,
      { now: () => NOW },
    );
  });

  it('hands out a Project lookup with the remote and what to read, and marks it claimed', async () => {
    await request('l-1');

    const { lookups, projectLookups: handed } = await claims.execute({ workerId: WORKER });

    expect(lookups).toEqual([]);
    expect(handed).toEqual([
      {
        id: 'l-1',
        kind: 'issue_list',
        projectId: PROJECT,
        remoteUrl: REMOTE,
        search: 'login',
        number: null,
      },
    ]);
    expect(projectLookups.lookups[0]).toMatchObject({
      status: 'claimed',
      claimedBy: WORKER,
      claimedAt: NOW,
    });
    expect((await claims.execute({ workerId: WORKER })).projectLookups).toEqual([]);
  });

  it('hands out at most five, the oldest first', async () => {
    for (let i = 0; i < 7; i += 1) {
      await request(`l-${i}`, PROJECT, new Date(NOW.getTime() - (10 - i) * 1000));
    }

    const { projectLookups: handed } = await claims.execute({ workerId: WORKER });

    expect(handed.map((lookup) => lookup.id)).toEqual(['l-0', 'l-1', 'l-2', 'l-3', 'l-4']);
  });

  it('never hands out a lookup of the definitions Project', async () => {
    projectDirectory.definitionsId = DEFINITIONS;
    await request('l-1', DEFINITIONS);

    expect((await claims.execute({ workerId: WORKER })).projectLookups).toEqual([]);
  });

  it('hands a claim older than the lease out again', async () => {
    await request('l-1');
    await claims.execute({ workerId: WORKER });
    const later = new ClaimLookupsHandler(
      projectDirectory,
      new InMemoryRunLookupRepository(new InMemoryRunRepository()),
      projectLookups,
      { now: () => new Date(NOW.getTime() + 121_000) },
    );

    const { projectLookups: handed } = await later.execute({ workerId: 'other-worker' });

    expect(handed.map((lookup) => lookup.id)).toEqual(['l-1']);
  });
});
