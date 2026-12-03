import { describe, expect, it } from 'vitest';
import {
  McpServerLimitReachedError,
  McpServerNameTakenError,
} from '../../../../domain/errors/mcp-server-errors.js';
import { InMemoryMcpServerRepository } from '../../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { InvalidMcpServerNameError } from '../../../../domain/value-objects/mcp-server-name.js';
import { InvalidMcpServerUrlError } from '../../../../domain/value-objects/mcp-server-url.js';
import { AddServerHandler } from '../handler.js';

const NOW = new Date('2026-12-03T10:00:00.000Z');

function handlerOver(repository = new InMemoryMcpServerRepository()) {
  return { repository, add: new AddServerHandler(repository, { now: () => NOW }) };
}

describe('AddServerHandler', () => {
  it('registers a server with its address in normal form and no check', async () => {
    const { repository, add } = handlerOver();

    const added = await add.execute({ name: 'docs', url: 'https://mcp.example.com' });

    expect(added).toMatchObject({
      name: 'docs',
      url: 'https://mcp.example.com/',
      lastCheck: null,
      createdAt: NOW,
    });
    expect(repository.servers.get(added.id)?.name.value).toBe('docs');
  });

  it('refuses a name of another form, and stores nothing', async () => {
    const { repository, add } = handlerOver();

    await expect(add.execute({ name: 'My_Docs', url: 'https://a.example.com' })).rejects.toThrow(
      InvalidMcpServerNameError,
    );
    expect(repository.servers.size).toBe(0);
  });

  it.each(['http://a.example.com', 'https://u:p@a.example.com', 'https://a.example.com/#x', ''])(
    'refuses the address %j, and stores nothing',
    async (url) => {
      const { repository, add } = handlerOver();

      await expect(add.execute({ name: 'docs', url })).rejects.toThrow(InvalidMcpServerUrlError);
      expect(repository.servers.size).toBe(0);
    },
  );

  it('refuses a name that is taken', async () => {
    const { add } = handlerOver();
    await add.execute({ name: 'docs', url: 'https://a.example.com' });

    await expect(add.execute({ name: 'docs', url: 'https://b.example.com' })).rejects.toThrow(
      McpServerNameTakenError,
    );
  });

  it('refuses the 51st server and keeps the 50', async () => {
    const { repository, add } = handlerOver();
    for (let index = 0; index < 50; index += 1) {
      await add.execute({ name: `s${index}`, url: 'https://a.example.com' });
    }

    await expect(add.execute({ name: 'one-more', url: 'https://a.example.com' })).rejects.toThrow(
      McpServerLimitReachedError,
    );
    expect(repository.servers.size).toBe(50);
  });
});
