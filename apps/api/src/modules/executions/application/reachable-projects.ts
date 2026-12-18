/**
 * The Projects a caller may reach, as plain data: their ids, or `null` for every Project. An
 * empty list reaches none.
 */
export type ReachableProjects = readonly string[] | null;

export function isReachable(reachable: ReachableProjects, projectId: string): boolean {
  return reachable === null || reachable.includes(projectId);
}
