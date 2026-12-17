import { AGENTS_DIRECTORY } from '@agentic-studio/agent-definitions';
import { describe, expect, it } from 'vitest';
import { DefinitionsTreeScope } from '../definitions-tree-scope.js';

describe('DefinitionsTreeScope', () => {
  it('lists at most twenty thousand entries', () => {
    expect(DefinitionsTreeScope.MAX_ENTRIES).toBe(20_000);
  });

  it('covers the agents folder unless told otherwise', () => {
    expect(DefinitionsTreeScope.of({}).path).toBe(AGENTS_DIRECTORY);
  });

  it('covers another top-level folder when named', () => {
    expect(DefinitionsTreeScope.of({ directory: 'skills' }).path).toBe('skills');
  });

  it('covers the whole tree, whatever folder is named', () => {
    expect(DefinitionsTreeScope.of({ whole: true }).path).toBe('');
    expect(DefinitionsTreeScope.of({ whole: true, directory: 'workflows' }).path).toBe('');
  });
});
