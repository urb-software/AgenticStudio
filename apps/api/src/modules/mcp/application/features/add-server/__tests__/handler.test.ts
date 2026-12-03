import { describe, expect, it } from 'vitest';
import {
  McpServerLimitReachedError,
  McpServerNameTakenError,
} from '../../../../domain/errors/mcp-server-errors.js';
import { InMemoryMcpServerRepository } from '../../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { InvalidMcpServerNameError } from '../../../../domain/value-objects/mcp-server-name.js';
import { InvalidMcpServerUrlError } from '../../../../domain/value-objects/mcp-server-url.js';
import { InvalidMcpServerTokenError } from '../../../../domain/value-objects/mcp-server-token.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { ServerTokens } from '../../../server-tokens.js';
import { AddServerHandler } from '../handler.js';

const NOW = new Date('2026-12-03T10:00:00.000Z');

function handlerOver(repository = new InMemoryMcpServerRepository()) {
  const secrets = new InMemorySecretStore();
  return {
    repository,
    secrets,
    add: new AddServerHandler(repository, new ServerTokens(secrets), { now: () => NOW }),
  };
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

  describe('with a token', () => {
    it('keeps the token in the secret store, the server row holds only a reference', async () => {
      const { repository, secrets, add } = handlerOver();

      const added = await add.execute({
        name: 'docs',
        url: 'https://a.example.com/mcp',
        token: 'fake-token-1',
      });

      expect(added.hasToken).toBe(true);
      expect(JSON.stringify(added)).not.toContain('fake-token-1');
      const ref = repository.servers.get(added.id)?.tokenRef;
      expect(ref).toBeTruthy();
      expect(secrets.values.get(ref!)).toBe('fake-token-1');
      expect(secrets.owners.get(ref!)).toBe('mcp.server-token');
    });

    it('says a server without a token has none', async () => {
      const { secrets, add } = handlerOver();

      const added = await add.execute({ name: 'docs', url: 'https://a.example.com/mcp' });

      expect(added.hasToken).toBe(false);
      expect(secrets.values.size).toBe(0);
    });

    it('refuses a token of another form without storing anything, and without echoing it', async () => {
      const { repository, secrets, add } = handlerOver();

      const refused = add.execute({
        name: 'docs',
        url: 'https://a.example.com/mcp',
        token: 'two words ${HOME}',
      });

      await expect(refused).rejects.toThrow(InvalidMcpServerTokenError);
      await expect(refused).rejects.toSatisfy(
        (error: Error) => !error.message.includes('two words'),
      );
      expect(repository.servers.size).toBe(0);
      expect(secrets.values.size).toBe(0);
    });

    it.each([
      ['a taken name', McpServerNameTakenError],
      ['the limit', McpServerLimitReachedError],
    ])('deletes the stored token again when the server is refused for %s', async (_what, error) => {
      const { repository, secrets, add } = handlerOver();
      if (error === McpServerNameTakenError) {
        await add.execute({ name: 'docs', url: 'https://a.example.com/mcp' });
      } else {
        for (let index = 0; index < 50; index += 1) {
          await add.execute({ name: `s${index}`, url: 'https://a.example.com' });
        }
      }
      const before = repository.servers.size;

      await expect(
        add.execute({ name: 'docs', url: 'https://b.example.com/mcp', token: 'fake-token-1' }),
      ).rejects.toThrow(error);

      expect(repository.servers.size).toBe(before);
      expect(secrets.values.size).toBe(0);
    });
  });
});
