import { AsyncLocalStorage } from 'node:async_hooks';

/** What one request learned about reach: that it was denied, and on which Project if known. */
export interface ReachMark {
  denied?: true;
  /** Only a canonical lower-case UUID; any other id is not kept. */
  projectId?: string;
}

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const current = new AsyncLocalStorage<ReachMark>();

/**
 * The port business code calls where it turns "outside the caller's reach" into a not-found
 * answer. It only records, for the request being tracked; it never changes the answer, and it
 * does nothing when no request is tracked (a session caller).
 */
export function recordReachDenial(projectId: string): void {
  const mark = current.getStore();
  if (mark === undefined || mark.denied) return;
  mark.denied = true;
  if (CANONICAL_UUID.test(projectId)) mark.projectId = projectId;
}

/** Runs `work` so that {@link recordReachDenial} calls made inside it land in `mark`. */
export function trackReachDenials<T>(mark: ReachMark, work: () => T): T {
  return current.run(mark, work);
}
