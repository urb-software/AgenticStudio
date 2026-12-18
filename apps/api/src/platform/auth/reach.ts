/**
 * Which Projects the caller of a request may reach: the operator session reaches all, an API
 * token the Projects it names or all of them (later ones too). Business modules ask this and
 * never learn how tokens are stored.
 */
export class Reach {
  private constructor(private readonly ids: ReadonlySet<string> | 'all') {}

  static all(): Reach {
    return new Reach('all');
  }

  static listed(projectIds: readonly string[]): Reach {
    return new Reach(new Set(projectIds));
  }

  /** The reach of a request nothing authenticated: no Project. */
  static none(): Reach {
    return new Reach(new Set());
  }

  allows(projectId: string): boolean {
    return this.ids === 'all' || this.ids.has(projectId);
  }

  /**
   * The Projects a query must be limited to, or `null` for no limit (all Projects). Lets a list
   * filter in its query instead of after paging; an empty array reaches nothing.
   */
  limitToProjects(): readonly string[] | null {
    return this.ids === 'all' ? null : [...this.ids];
  }

  filter(projectIds: readonly string[]): string[] {
    return projectIds.filter((id) => this.allows(id));
  }
}
