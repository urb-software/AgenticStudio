import type { ProjectLookupFacts } from './project-lookup-facts.js';

/** What the decision needs to know about the latest lookup of a question. */
/** `show`: answer from it as it is; `wait`: it is still being answered; `ask`: record a new one. */
export type ProjectLookupDecision = 'show' | 'wait' | 'ask';

/**
 * Whether the latest lookup of a question is shown again or a new one is asked: a done answer is
 * reused for a minute, a failed one for a few seconds (a poll sees it, a retry asks anew), an open
 * one while it is young, and one waiting out a rate limit is shown as it is.
 */
export class ProjectLookupReuse {
  private constructor(readonly decision: ProjectLookupDecision) {}

  static readonly DONE_SECONDS = 60;
  static readonly FAILED_SECONDS = 5;
  static readonly OPEN_SECONDS = 60;

  /** With `retry` (the operator asked again) a failed answer is never shown again. */
  static of(latest: ProjectLookupFacts | null, now: Date, retry = false): ProjectLookupReuse {
    return new ProjectLookupReuse(ProjectLookupReuse.decide(latest, now, retry));
  }

  private static decide(
    latest: ProjectLookupFacts | null,
    now: Date,
    retry: boolean,
  ): ProjectLookupDecision {
    if (latest === null) return 'ask';
    const since = (time: Date | null): number =>
      time === null ? Number.POSITIVE_INFINITY : (now.getTime() - time.getTime()) / 1000;
    switch (latest.status) {
      case 'done':
        return since(latest.finishedAt) <= ProjectLookupReuse.DONE_SECONDS ? 'show' : 'ask';
      case 'failed':
        if (retry) return 'ask';
        return since(latest.finishedAt) <= ProjectLookupReuse.FAILED_SECONDS ? 'show' : 'ask';
      case 'requested':
        // Rate limited: it waits for its retry, and the operator is told why.
        if (latest.retryAt !== null && latest.retryAt.getTime() > now.getTime()) return 'show';
        return since(latest.requestedAt) <= ProjectLookupReuse.OPEN_SECONDS ? 'wait' : 'ask';
      case 'claimed':
        return since(latest.requestedAt) <= ProjectLookupReuse.OPEN_SECONDS ? 'wait' : 'ask';
    }
  }
}
