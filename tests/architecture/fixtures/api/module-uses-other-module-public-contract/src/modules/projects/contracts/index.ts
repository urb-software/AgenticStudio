export const SHELF_LOOKUP = Symbol('SHELF_LOOKUP');

export interface ShelfLookup {
  forProject(projectId: string): Promise<string | null>;
}
