'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { issueNumberOf } from './issue-number';

/** Announced after the address changes by our own hand: `popstate` only fires on navigation. */
const CHANGED = 'studio:issue-filter';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

/** What the address says (`?issue=`), before it is checked; nothing on the server. */
const read = () => new URLSearchParams(window.location.search).get('issue') ?? '';

/**
 * The Issue number the Runs list is narrowed to, kept in the address (`?issue=12`) so the view
 * can be shared and survives a reload. A value that is not an Issue number counts as no filter.
 * Changing it replaces the history entry, so Back leaves the page rather than stepping through
 * filters.
 */
export function useIssueFilter(): { issue: number | null; set: (issue: number | null) => void } {
  const text = useSyncExternalStore(subscribe, read, () => '');
  const set = useCallback((issue: number | null) => {
    const url = new URL(window.location.href);
    if (issue === null) url.searchParams.delete('issue');
    else url.searchParams.set('issue', String(issue));
    window.history.replaceState(window.history.state, '', url);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return { issue: issueNumberOf(text), set };
}
