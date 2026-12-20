import { AsyncLocalStorage } from 'node:async_hooks';

/** What one request learned about reach: the Project it was denied on, if any. */
export interface ReachMark {
  deniedProjectId?: string;
}

const current = new AsyncLocalStorage<ReachMark>();

/**
 * The port business code calls where it turns "outside the caller's reach" into a not-found
 * answer. It only records, for the request being tracked; it never changes the answer, and it
 * does nothing when no request is tracked (a session caller).
 */
export function recordReachDenial(projectId: string): void {
  const mark = current.getStore();
  if (mark !== undefined) mark.deniedProjectId ??= projectId;
}

/** Runs `work` so that {@link recordReachDenial} calls made inside it land in `mark`. */
export function trackReachDenials<T>(mark: ReachMark, work: () => T): T {
  return current.run(mark, work);
}
