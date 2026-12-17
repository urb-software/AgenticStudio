import { describe, expect, it } from 'vitest';
import type { ProjectKind } from '../../../../../projects/contracts/index.js';
import { FakeProjectDirectory } from '../../../__tests__/fake-project-directory.js';
import { ProjectNotFoundError } from '../../../../domain/errors/mcp-server-errors.js';
import {
  DOCS_ID,
  OTHER_PROJECT_ID,
  PROJECT_ID,
  registryWith,
  WIKI_ID,
} from '../../../../domain/repositories/__tests__/mcp-fixtures.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { ServerTokens } from '../../../server-tokens.js';
import { TakeRunServersHandler } from '../handler.js';

const kinds = (kind: ProjectKind | null) => {
  const directory = new FakeProjectDirectory();
  directory.kindOf = () => Promise.resolve(kind);
  directory.definitionsProjectId = () => Promise.resolve(null);
  return directory;
};

async function setup() {
  const secrets = new InMemorySecretStore();
  const ref = await secrets.put('fake-token-1', { owner: 'mcp.server-token' });
  const { registry, bindings } = registryWith(
    [DOCS_ID, 'docs', 'https://docs.example.com/mcp', ref],
    [WIKI_ID, 'wiki', 'https://wiki.example.com/mcp'],
  );
  bindings.sets.set(PROJECT_ID, [WIKI_ID, DOCS_ID]);
  const handler = (kind: ProjectKind | null = 'code') =>
    new TakeRunServersHandler(kinds(kind), bindings, registry, new ServerTokens(secrets));
  return { secrets, ref, registry, handler };
}

describe('TakeRunServersHandler', () => {
  it('takes the switched-on servers by name, a token only for a server that has one', async () => {
    const { handler } = await setup();

    expect(await handler().execute({ projectId: PROJECT_ID })).toEqual([
      { name: 'docs', url: 'https://docs.example.com/mcp', token: 'fake-token-1' },
      { name: 'wiki', url: 'https://wiki.example.com/mcp', token: null },
    ]);
  });

  it('takes none for a project with none switched on', async () => {
    const { handler } = await setup();

    expect(await handler().execute({ projectId: OTHER_PROJECT_ID })).toEqual([]);
  });

  it('is not found for an unknown project', async () => {
    const { handler } = await setup();

    await expect(handler(null).execute({ projectId: PROJECT_ID })).rejects.toThrow(
      ProjectNotFoundError,
    );
  });

  it('fails instead of taking a server without the token it has, so no Run starts without it', async () => {
    const { secrets, ref, handler } = await setup();
    secrets.values.delete(ref);

    await expect(handler().execute({ projectId: PROJECT_ID })).rejects.toThrow();
  });
});
