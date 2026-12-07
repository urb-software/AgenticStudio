'use client';

import { useProject } from '../../api/project-reads';

/** The project's name for the Studio Shell breadcrumb, from the same cached query. */
export function ProjectName({ projectId }: { projectId: string }) {
  const { data } = useProject(projectId);
  return <>{data?.name ?? 'Project'}</>;
}
