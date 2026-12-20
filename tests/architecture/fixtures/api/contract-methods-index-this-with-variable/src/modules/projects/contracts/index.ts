export const PROJECT_DIRECTORY = Symbol('PROJECT_DIRECTORY');

export interface ProjectDirectory {
  current(): Promise<string | null>;
  snapshot(): Promise<string | null>;
  names(): Promise<string[]>;
}
