import { describe, expect, it } from 'vitest';
import { type RestoreData } from '../../../../../__tests__/restore-data.js';
import { ProjectLookup } from '../project-lookup.js';

const T0 = new Date('2026-12-04T10:00:00.000Z');
const T1 = new Date('2026-12-04T10:01:00.000Z');
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const OTHER = '7a2d3b5f-0c8e-4d4b-9f32-1e6a7b8c9d0e';
const REMOTE = 'https://github.com/acme/shop.git';

const REQUESTED: RestoreData<typeof ProjectLookup> = {
  id: 'l-1',
  projectId: 'p-1',
  kind: 'issue_list',
  remoteUrl: REMOTE,
  search: 'login',
  number: null,
  status: 'requested',
  requestedAt: T0,
  claimedBy: null,
  claimedAt: null,
  retryAt: null,
  finishedAt: null,
  error: null,
  result: null,
};
const requested = () =>
  ProjectLookup.request({
    id: 'l-1',
    projectId: 'p-1',
    kind: 'issue_list',
    remoteUrl: REMOTE,
    search: 'login',
    now: T0,
  });
const claimed = () =>
  ProjectLookup.restore({ ...REQUESTED, status: 'claimed', claimedBy: WORKER, claimedAt: T0 });
const LIST = { kind: 'issue_list', issues: [] } as const;

describe('ProjectLookup', () => {
  it('is requested for a Project with the remote and the search, open, and waits for a worker', () => {
    expect(requested()).toEqual(ProjectLookup.restore(REQUESTED));
    expect(requested().isOpen).toBe(true);
  });

  it('names the number of an Issue lookup, and refuses a number on any other kind', () => {
    const one = ProjectLookup.request({
      id: 'l-2',
      projectId: 'p-1',
      kind: 'issue',
      remoteUrl: REMOTE,
      number: 7,
      now: T0,
    });
    expect(one).toMatchObject({ number: 7, search: null });
    expect(() =>
      ProjectLookup.request({
        id: 'l-3',
        projectId: 'p-1',
        kind: 'issue',
        remoteUrl: REMOTE,
        now: T0,
      }),
    ).toThrow(TypeError);
    expect(() =>
      ProjectLookup.request({
        id: 'l-4',
        projectId: 'p-1',
        kind: 'issue_list',
        remoteUrl: REMOTE,
        number: 1,
        now: T0,
      }),
    ).toThrow(TypeError);
  });

  it('says whether it ended within a number of seconds', () => {
    const done = ProjectLookup.restore({
      ...REQUESTED,
      status: 'done',
      claimedBy: WORKER,
      finishedAt: T0,
      result: LIST,
    });
    expect(done.endedWithin(60, new Date(T0.getTime() + 60_000))).toBe(true);
    expect(done.endedWithin(60, new Date(T0.getTime() + 60_001))).toBe(false);
    expect(requested().endedWithin(60, T1)).toBe(false);
  });

  describe('complete', () => {
    it('stores the answer of the worker that holds it, once', () => {
      const lookup = claimed();

      expect(lookup.complete(WORKER, LIST, T1)).toBe('stored');
      expect(lookup).toMatchObject({ status: 'done', finishedAt: T1, result: LIST, error: null });
      expect(lookup.isOpen).toBe(false);
      expect(lookup.complete(WORKER, LIST, T1)).toBe('duplicate');
    });

    it('refuses another worker, and a lookup nobody holds', () => {
      expect(claimed().complete(OTHER, LIST, T1)).toBe('not_held');
      expect(requested().complete(WORKER, LIST, T1)).toBe('not_held');
    });
  });

  describe('fail', () => {
    it('ends the lookup with the reason', () => {
      const lookup = claimed();

      expect(lookup.fail(WORKER, 'No permission.', null, T1)).toBe('stored');
      expect(lookup).toMatchObject({ status: 'failed', finishedAt: T1, error: 'No permission.' });
      expect(lookup.fail(WORKER, 'No permission.', null, T1)).toBe('duplicate');
    });

    it('puts a rate-limited lookup back in the queue to wait', () => {
      const lookup = claimed();

      expect(lookup.fail(WORKER, 'Wait.', 90, T1)).toBe('stored');
      expect(lookup).toMatchObject({
        status: 'requested',
        claimedBy: null,
        retryAt: new Date(T1.getTime() + 90_000),
        error: 'Wait.',
      });
      expect(lookup.fail(WORKER, 'Wait.', 90, T1)).toBe('duplicate');
    });

    it('refuses another worker', () => {
      expect(claimed().fail(OTHER, 'x', null, T1)).toBe('not_held');
    });
  });
});
