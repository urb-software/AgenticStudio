import { recordReachDenial } from '../../../platform/auth/reach-denials.js';
import { ProjectReach } from '../domain/value-objects/project-reach.js';
import type { ReachableProjects } from '../domain/value-objects/reachable-projects.js';

/**
 * Whether a Project is within the caller's reach; a refusal is also reported to the platform,
 * so the audit can tell it from a missing resource; the caller still answers a plain not-found.
 */
export function admitWithinReach(reachable: ReachableProjects, projectId: string): boolean {
  const allowed = ProjectReach.of(reachable).allows(projectId);
  if (!allowed) recordReachDenial(projectId);
  return allowed;
}
