import type { ReachableProjects } from './reachable-projects.js';

/** The one rule behind every "outside the reach is not found": is a Project within the reach. */
export class ProjectReach {
  private constructor(private readonly reach: ReachableProjects) {}

  static of(reach: ReachableProjects): ProjectReach {
    return new ProjectReach(reach);
  }

  allows(projectId: string): boolean {
    return this.reach === null || this.reach.includes(projectId);
  }
}
