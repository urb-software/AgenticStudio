/** Reads of a Project's Issues; the worker protocol's list is pinned to this one by a test. */
export const PROJECT_LOOKUP_KINDS = ['issue_list', 'issue'] as const;
export type ProjectLookupKind = (typeof PROJECT_LOOKUP_KINDS)[number];
