import { describe, expect, it } from 'vitest';
import type { ProjectKind } from '../../../../../projects/contracts/index.js';
import { FakeProjectDirectory } from '../../../__tests__/fake-project-directory.js';
import {
  McpServersUnknownError,
  ProjectNotFoundError,
  TooManyServersChosenError,
} from '../../../../domain/errors/mcp-server-errors.js';
import {
  DOCS_ID,
  OTHER_PROJECT_ID,
  PROJECT_ID,
  standardRegistry,
  WIKI_ID,
} from '../../../../domain/repositories/__tests__/mcp-fixtures.js';
import { SetProjectServersHandler } from '../handler.js';

const kinds = (kind: ProjectKind | null) => {
  const directory = new FakeProjectDirectory();
  directory.kindOf = () => Promise.resolve(kind);
  directory.definitionsProjectId = () => Promise.resolve(null);
  return directory;
};

function handlerOver(kind: ProjectKind | null = 'code') {
  const { bindings } = standardRegistry();
  return { bindings, handler: new SetProjectServersHandler(kinds(kind), bindings) };
}

describe('SetProjectServersHandler', () => {
  it('replaces the set, so a server left out is switched off', async () => {
    const { bindings, handler } = handlerOver();

    await handler.execute({ projectId: PROJECT_ID, serverIds: [DOCS_ID, WIKI_ID] });
    await handler.execute({ projectId: PROJECT_ID, serverIds: [WIKI_ID] });

    expect(bindings.sets.get(PROJECT_ID)).toEqual([WIKI_ID]);
  });

  it('switches everything off with an empty set, for this project only', async () => {
    const { bindings, handler } = handlerOver();
    await handler.execute({ projectId: PROJECT_ID, serverIds: [DOCS_ID] });
    await handler.execute({ projectId: OTHER_PROJECT_ID, serverIds: [DOCS_ID] });

    await handler.execute({ projectId: PROJECT_ID, serverIds: [] });

    expect(bindings.sets.get(PROJECT_ID)).toEqual([]);
    expect(bindings.sets.get(OTHER_PROJECT_ID)).toEqual([DOCS_ID]);
  });

  it('counts an id given twice once', async () => {
    const { bindings, handler } = handlerOver();

    await handler.execute({ projectId: PROJECT_ID, serverIds: [DOCS_ID, DOCS_ID] });

    expect(bindings.sets.get(PROJECT_ID)).toEqual([DOCS_ID]);
  });

  it('refuses an unknown server and an id of another form, and changes nothing', async () => {
    const { bindings, handler } = handlerOver();
    await handler.execute({ projectId: PROJECT_ID, serverIds: [DOCS_ID] });
    const unknown = '9f5a3c4d-7e61-4cad-9a2f-3b4c5d6e7f80';

    await expect(
      handler.execute({ projectId: PROJECT_ID, serverIds: [WIKI_ID, unknown] }),
    ).rejects.toThrow(McpServersUnknownError);
    await expect(
      handler.execute({ projectId: PROJECT_ID, serverIds: ['not-an-id'] }),
    ).rejects.toThrow(McpServersUnknownError);

    expect(bindings.sets.get(PROJECT_ID)).toEqual([DOCS_ID]);
  });

  it('names the ids that are unknown', async () => {
    const { handler } = handlerOver();
    const unknown = '9f5a3c4d-7e61-4cad-9a2f-3b4c5d6e7f80';

    const error = await handler
      .execute({ projectId: PROJECT_ID, serverIds: [DOCS_ID, unknown] })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ ids: [unknown] });
  });

  it('is not found for an unknown project', async () => {
    const { handler } = handlerOver(null);

    await expect(handler.execute({ projectId: PROJECT_ID, serverIds: [] })).rejects.toThrow(
      ProjectNotFoundError,
    );
  });

  it('refuses more servers than the registry can hold', async () => {
    const { handler } = handlerOver();
    const many = Array.from(
      { length: 51 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );

    await expect(handler.execute({ projectId: PROJECT_ID, serverIds: many })).rejects.toThrow(
      TooManyServersChosenError,
    );
  });
});
