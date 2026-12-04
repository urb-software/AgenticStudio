import { describe, expect, it } from 'vitest';
import type { ProjectLookupFacts } from '../project-lookup-facts.js';
import { ProjectLookupReuse } from '../project-lookup-reuse.js';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);
const later = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const facts = (patch: Partial<ProjectLookupFacts>): ProjectLookupFacts => ({
  status: 'requested',
  requestedAt: ago(1),
  retryAt: null,
  finishedAt: null,
  ...patch,
});

describe('ProjectLookupReuse', () => {
  it('asks when there is no lookup yet', () => {
    expect(ProjectLookupReuse.of(null, NOW).decision).toBe('ask');
  });

  it('shows a done answer for a minute, then asks again', () => {
    const done = (seconds: number) =>
      facts({ status: 'done', requestedAt: ago(seconds + 5), finishedAt: ago(seconds) });

    expect(ProjectLookupReuse.of(done(60), NOW).decision).toBe('show');
    expect(ProjectLookupReuse.of(done(61), NOW).decision).toBe('ask');
  });

  it('shows a failed answer for a few seconds, so a retry asks again', () => {
    const failed = (seconds: number) =>
      facts({ status: 'failed', requestedAt: ago(seconds + 5), finishedAt: ago(seconds) });

    expect(ProjectLookupReuse.of(failed(5), NOW).decision).toBe('show');
    expect(ProjectLookupReuse.of(failed(6), NOW).decision).toBe('ask');
  });

  it('does not show a failed answer again when the operator asks again', () => {
    const failed = facts({ status: 'failed', requestedAt: ago(5), finishedAt: ago(1) });

    expect(ProjectLookupReuse.of(failed, NOW).decision).toBe('show');
    expect(ProjectLookupReuse.of(failed, NOW, true).decision).toBe('ask');
    const done = facts({ status: 'done', requestedAt: ago(5), finishedAt: ago(1) });
    expect(ProjectLookupReuse.of(done, NOW, true).decision).toBe('show');
  });

  it('waits for an open lookup while it is young, and asks again when it is old', () => {
    for (const status of ['requested', 'claimed'] as const) {
      expect(ProjectLookupReuse.of(facts({ status, requestedAt: ago(60) }), NOW).decision).toBe(
        'wait',
      );
      expect(ProjectLookupReuse.of(facts({ status, requestedAt: ago(61) }), NOW).decision).toBe(
        'ask',
      );
    }
  });

  it('shows a lookup that waits out a rate limit, even an old one, until its time has come', () => {
    expect(
      ProjectLookupReuse.of(facts({ requestedAt: ago(500), retryAt: later(30) }), NOW).decision,
    ).toBe('show');
    expect(
      ProjectLookupReuse.of(facts({ requestedAt: ago(500), retryAt: ago(1) }), NOW).decision,
    ).toBe('ask');
  });
});
