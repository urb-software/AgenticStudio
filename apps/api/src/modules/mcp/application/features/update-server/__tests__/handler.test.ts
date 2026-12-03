import { describe, expect, it } from 'vitest';
import { McpServer } from '../../../../domain/entities/mcp-server.js';
import {
  McpServerNameTakenError,
  McpServerNotFoundError,
} from '../../../../domain/errors/mcp-server-errors.js';
import { InMemoryMcpServerRepository } from '../../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { ConnectionCheck } from '../../../../domain/value-objects/connection-check.js';
import { InvalidMcpServerNameError } from '../../../../domain/value-objects/mcp-server-name.js';
import { McpServerName } from '../../../../domain/value-objects/mcp-server-name.js';
import { InvalidMcpServerUrlError } from '../../../../domain/value-objects/mcp-server-url.js';
import { McpServerUrl } from '../../../../domain/value-objects/mcp-server-url.js';
import { InvalidMcpServerTokenError } from '../../../../domain/value-objects/mcp-server-token.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { ServerTokens } from '../../../server-tokens.js';
import { UpdateServerHandler } from '../handler.js';

const NOW = new Date('2026-12-03T10:00:00.000Z');
const ID = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const OTHER = '4a3c9d2f-5e6b-4c7d-8e8f-9a0b1c2d3e4f';
const UNKNOWN = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function setup() {
  const repository = new InMemoryMcpServerRepository();
  const checked = McpServer.create(
    ID,
    McpServerName.of('docs'),
    McpServerUrl.of('https://a.example.com/mcp'),
    NOW,
  ).withCheck(ConnectionCheck.answered(NOW, []), McpServerUrl.of('https://a.example.com/mcp'));
  repository.servers.set(ID, checked);
  repository.servers.set(
    OTHER,
    McpServer.create(
      OTHER,
      McpServerName.of('wiki'),
      McpServerUrl.of('https://w.example.com/mcp'),
      NOW,
    ),
  );
  const secrets = new InMemorySecretStore();
  return {
    repository,
    secrets,
    update: new UpdateServerHandler(repository, new ServerTokens(secrets)),
  };
}

describe('UpdateServerHandler', () => {
  it('renames a server and keeps its last check', async () => {
    const { update } = setup();

    const changed = await update.execute({ id: ID, name: 'manuals' });

    expect(changed.name).toBe('manuals');
    expect(changed.lastCheck?.ok).toBe(true);
  });

  it('changes the address and clears the last check', async () => {
    const { repository, update } = setup();

    const changed = await update.execute({ id: ID, url: 'https://b.example.com/mcp' });

    expect(changed.url).toBe('https://b.example.com/mcp');
    expect(changed.lastCheck).toBeNull();
    expect(repository.servers.get(ID)?.lastCheck).toBeNull();
  });

  it('is not found for an id nobody has, or one that is not an id', async () => {
    const { update } = setup();

    await expect(update.execute({ id: UNKNOWN, name: 'x' })).rejects.toThrow(
      McpServerNotFoundError,
    );
    await expect(update.execute({ id: 'not-an-id', name: 'x' })).rejects.toThrow(
      McpServerNotFoundError,
    );
  });

  it('refuses a name that is taken and a name or address of another form', async () => {
    const { repository, update } = setup();

    await expect(update.execute({ id: ID, name: 'wiki' })).rejects.toThrow(McpServerNameTakenError);
    await expect(update.execute({ id: ID, name: 'A_B' })).rejects.toThrow(
      InvalidMcpServerNameError,
    );
    await expect(update.execute({ id: ID, url: 'http://a.example.com' })).rejects.toThrow(
      InvalidMcpServerUrlError,
    );
    expect(repository.servers.get(ID)?.name.value).toBe('docs');
  });

  describe('its token', () => {
    async function withToken() {
      const parts = setup();
      const old = await parts.update.execute({ id: ID, token: 'fake-token-old' });
      const oldRef = parts.repository.servers.get(ID)!.tokenRef!;
      return { ...parts, old, oldRef };
    }

    it('sets a token, answers only that there is one, and clears the last check', async () => {
      const { repository, secrets, update } = setup();

      const changed = await update.execute({ id: ID, token: 'fake-token-1' });

      expect(changed.hasToken).toBe(true);
      expect(changed.lastCheck).toBeNull();
      expect(JSON.stringify(changed)).not.toContain('fake-token-1');
      expect(secrets.values.get(repository.servers.get(ID)!.tokenRef!)).toBe('fake-token-1');
    });

    it('replaces the token and deletes the earlier secret', async () => {
      const { repository, secrets, update, oldRef } = await withToken();

      await update.execute({ id: ID, token: 'fake-token-new' });

      const ref = repository.servers.get(ID)!.tokenRef!;
      expect(ref).not.toBe(oldRef);
      expect(secrets.values.get(ref)).toBe('fake-token-new');
      expect(secrets.values.has(oldRef)).toBe(false);
      expect(secrets.values.size).toBe(1);
    });

    it('removes the token with null and deletes the secret', async () => {
      const { repository, secrets, update } = await withToken();

      const changed = await update.execute({ id: ID, token: null });

      expect(changed.hasToken).toBe(false);
      expect(repository.servers.get(ID)!.tokenRef).toBeNull();
      expect(secrets.values.size).toBe(0);
    });

    it('leaves the token alone when the request has none, also for a rename', async () => {
      const { repository, secrets, update, oldRef } = await withToken();

      await update.execute({ id: ID, name: 'manuals' });

      expect(repository.servers.get(ID)!.tokenRef).toBe(oldRef);
      expect(secrets.values.get(oldRef)).toBe('fake-token-old');
    });

    it('refuses a token of another form and keeps the one it has', async () => {
      const { repository, secrets, update, oldRef } = await withToken();

      await expect(update.execute({ id: ID, token: 'has space' })).rejects.toThrow(
        InvalidMcpServerTokenError,
      );

      expect(repository.servers.get(ID)!.tokenRef).toBe(oldRef);
      expect(secrets.values.size).toBe(1);
    });

    it('deletes the new secret again when the edit is refused for a taken name', async () => {
      const { secrets, update } = await withToken();

      await expect(
        update.execute({ id: ID, name: 'wiki', token: 'fake-token-new' }),
      ).rejects.toThrow(McpServerNameTakenError);

      expect(secrets.values.size).toBe(1);
      expect([...secrets.values.values()]).toEqual(['fake-token-old']);
    });

    it('deletes the new secret again when the server is gone', async () => {
      const { secrets, update } = setup();

      await expect(update.execute({ id: UNKNOWN, token: 'fake-token-1' })).rejects.toThrow(
        McpServerNotFoundError,
      );

      expect(secrets.values.size).toBe(0);
    });
  });
});
