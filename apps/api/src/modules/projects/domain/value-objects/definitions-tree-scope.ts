import { AGENTS_DIRECTORY } from '@agentic-studio/agent-definitions';

export interface DefinitionsTreeScopeOptions {
  /** The whole tree instead of one folder. */
  whole?: boolean;
  /** Another folder than `agents/`; ignored with `whole`. */
  directory?: 'agents' | 'skills' | 'workflows';
}

/** The part of the definitions Clone's tree a listing covers: one top-level folder, or all of it. */
export class DefinitionsTreeScope {
  /** Most entries a listing returns; a larger tree is cut and reported as truncated. */
  static readonly MAX_ENTRIES = 20_000;

  private constructor(readonly path: string) {}

  /** The path to list: empty for the whole tree, the folder named, or `agents` by default. */
  static of(options: DefinitionsTreeScopeOptions): DefinitionsTreeScope {
    return new DefinitionsTreeScope(options.whole ? '' : (options.directory ?? AGENTS_DIRECTORY));
  }
}
