'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '../../../platform/api';

// The read the Studio shell needs (the breadcrumb's project name). Kept apart from
// `projects-queries.ts` so the shell's entry point does not reach every mutation of the module.

/** One project's detail (with its Repository summary). */
export const projectKey = (projectId: string) => ['projects', projectId] as const;

/** One project with a summary of its Repository (`repository: null` when none). */
export function useProject(projectId: string) {
  return useQuery({ queryKey: projectKey(projectId), queryFn: () => api.getProject(projectId) });
}
