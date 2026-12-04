import type { ProjectLookupKind } from './project-lookup-kind.js';

export interface ProjectLookupRequest {
  id: string;
  projectId: string;
  kind: ProjectLookupKind;
  /** The Project's remote as connected, never a credential. */
  remoteUrl: string;
  /** For `issue_list`: the trimmed search text; absent for none. */
  search?: string;
  /** For `issue`: the Issue's number. */
  number?: number;
  now: Date;
}
