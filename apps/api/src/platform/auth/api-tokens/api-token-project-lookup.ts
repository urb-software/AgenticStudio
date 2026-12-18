export const API_TOKEN_PROJECT_LOOKUP = Symbol('API_TOKEN_PROJECT_LOOKUP');

/**
 * The one thing API tokens need from Projects: which of these ids exist, with their names. The
 * `projects` module provides it, so platform auth imports no business module.
 */
export interface ApiTokenProjectLookup {
  /** The names by id; an id that names no Project, or is not a UUID, has no entry. */
  projectNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>>;
}
