import { describe, expect, it } from 'vitest';
import type { ProjectKind } from '../../../../../projects/contracts/index.js';
import { FakeProjectDirectory } from '../../../__tests__/fake-project-directory.js';
import { ProjectNotFoundError } from '../../../../domain/errors/mcp-server-errors.js';
import {
  DOCS_ID,
  OTHER_PROJECT_ID,
  PROJECT_ID,
  standardRegistry,
  WIKI_ID,
} from '../../../../domain/repositories/__tests__/mcp-fixtures.js';
import { GetProjectServersHandler } from '../handler.js';

const kinds = (kind: ProjectKind | null) => {
  const directory = new FakeProjectDirectory();
  directory.kindOf = () => Promise.resolve(kind);
  directory.definitionsProjectId = () => Promise.resolve(null);
  return directory;
};

describe('GetProjectServersHandler', () => {
  it('lists the servers switched on for the project by name, and none for another project', async () => {
    const { registry, bindings } = standardRegistry();
    bindings.sets.set(PROJECT_ID, [WIKI_ID, DOCS_ID]);
    const handler = new GetProjectServersHandler(kinds('code'), bindings, registry);

    expect(await handler.execute({ projectId: PROJECT_ID })).toEqual([
      { id: DOCS_ID, name: 'docs', url: 'https://docs.example.com/mcp' },
      { id: WIKI_ID, name: 'wiki', url: 'https://wiki.example.com/mcp' },
    ]);
    expect(await handler.execute({ projectId: OTHER_PROJECT_ID })).toEqual([]);
  });

  it('is not found for an unknown project', async () => {
    const { registry, bindings } = standardRegistry();

    await expect(
      new GetProjectServersHandler(kinds(null), bindings, registry).execute({
        projectId: PROJECT_ID,
      }),
    ).rejects.toThrow(ProjectNotFoundError);
  });

  it('leaves out a server that was removed after it was read', async () => {
    const { registry, bindings } = standardRegistry();
    bindings.sets.set(PROJECT_ID, [DOCS_ID, WIKI_ID]);
    registry.servers.delete(WIKI_ID);

    const listed = await new GetProjectServersHandler(kinds('code'), bindings, registry).execute({
      projectId: PROJECT_ID,
    });

    expect(listed.map((server) => server.name)).toEqual(['docs']);
  });
});
