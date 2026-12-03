import { describe, expect, it } from 'vitest';
import { McpServer } from '../../../../domain/entities/mcp-server.js';
import { McpServerNotFoundError } from '../../../../domain/errors/mcp-server-errors.js';
import { InMemoryMcpServerRepository } from '../../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { McpServerName } from '../../../../domain/value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../../../domain/value-objects/mcp-server-url.js';
import type { ConnectionOutcome, McpConnectionChecker } from '../../../ports/connection-checker.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { ServerTokens } from '../../../server-tokens.js';
import { CheckServerHandler } from '../handler.js';

const NOW = new Date('2026-12-03T10:00:00.000Z');
const ID = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';

class FakeChecker implements McpConnectionChecker {
  readonly asked: string[] = [];
  readonly tokens: (string | undefined)[] = [];
  constructor(
    private readonly outcome: ConnectionOutcome,
    private readonly during: () => void = () => undefined,
  ) {}

  check(url: string, token?: string): Promise<ConnectionOutcome> {
    this.asked.push(url);
    this.tokens.push(token);
    this.during();
    return Promise.resolve(this.outcome);
  }
}

function setup(
  outcome: ConnectionOutcome,
  during?: (repository: InMemoryMcpServerRepository) => void,
) {
  const repository = new InMemoryMcpServerRepository();
  repository.servers.set(
    ID,
    McpServer.create(
      ID,
      McpServerName.of('docs'),
      McpServerUrl.of('https://a.example.com/mcp'),
      NOW,
    ),
  );
  const checker = new FakeChecker(outcome, () => during?.(repository));
  const secrets = new InMemorySecretStore();
  const handler = new CheckServerHandler(repository, checker, new ServerTokens(secrets), {
    now: () => NOW,
  });
  return { repository, checker, secrets, handler };
}

describe('CheckServerHandler', () => {
  it('contacts the stored address and keeps the tools it listed as the last check', async () => {
    const { repository, checker, handler } = setup({
      ok: true,
      tools: [{ name: 'search', description: 'Find <b>things</b>' }],
    });

    const result = await handler.execute({ id: ID });

    expect(checker.asked).toEqual(['https://a.example.com/mcp']);
    expect(result).toEqual({
      at: NOW,
      ok: true,
      reason: null,
      tools: [{ name: 'search', description: 'Find <b>things</b>' }],
    });
    expect(repository.servers.get(ID)?.lastCheck?.tools).toHaveLength(1);
  });

  it('keeps the reason of a failed check as the last check', async () => {
    const { repository, handler } = setup({ ok: false, reason: 'The connection was refused.' });

    const result = await handler.execute({ id: ID });

    expect(result).toMatchObject({ ok: false, reason: 'The connection was refused.', tools: [] });
    expect(repository.servers.get(ID)?.lastCheck?.reason).toBe('The connection was refused.');
  });

  it('bounds what the server listed', async () => {
    const { handler } = setup({
      ok: true,
      tools: Array.from({ length: 300 }, (_, index) => ({ name: `t${index}`, description: '' })),
    });

    expect((await handler.execute({ id: ID })).tools).toHaveLength(200);
  });

  it('shows the result but keeps no check when the address changed meanwhile', async () => {
    const { repository, handler } = setup({ ok: true, tools: [] }, (store) => {
      const current = store.servers.get(ID)!;
      store.servers.set(ID, current.edited({ url: McpServerUrl.of('https://b.example.com/mcp') }));
    });

    const result = await handler.execute({ id: ID });

    expect(result.ok).toBe(true);
    expect(repository.servers.get(ID)?.lastCheck).toBeNull();
  });

  it('shows the result when the server was removed meanwhile', async () => {
    const { handler } = setup({ ok: true, tools: [] }, (store) => store.servers.delete(ID));

    expect((await handler.execute({ id: ID })).ok).toBe(true);
  });

  it('is not found for an unknown id, and contacts nothing', async () => {
    const { checker, handler } = setup({ ok: true, tools: [] });

    await expect(handler.execute({ id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d' })).rejects.toThrow(
      McpServerNotFoundError,
    );
    await expect(handler.execute({ id: 'nope' })).rejects.toThrow(McpServerNotFoundError);
    expect(checker.asked).toEqual([]);
  });

  describe('with a token', () => {
    async function withToken(outcome: ConnectionOutcome = { ok: true, tools: [] }) {
      const parts = setup(outcome);
      const ref = await parts.secrets.put('fake-token-1', { owner: 'mcp.server-token' });
      parts.repository.servers.set(ID, parts.repository.servers.get(ID)!.edited({ tokenRef: ref }));
      return { ...parts, ref };
    }

    it('sends the token to the server it checks', async () => {
      const { checker, handler } = await withToken();

      await handler.execute({ id: ID });

      expect(checker.tokens).toEqual(['fake-token-1']);
    });

    it('sends no token for a server that has none', async () => {
      const { checker, handler } = setup({ ok: true, tools: [] });

      await handler.execute({ id: ID });

      expect(checker.tokens).toEqual([undefined]);
    });

    it.each([
      ['replaced', 'other-ref'],
      ['removed', null],
    ])(
      'shows the result but keeps no check when the token was %s meanwhile',
      async (_what, next) => {
        const { repository, secrets, handler } = setup({ ok: true, tools: [] }, (store) => {
          store.servers.set(ID, store.servers.get(ID)!.edited({ tokenRef: next }));
        });
        const ref = await secrets.put('fake-token-1', { owner: 'mcp.server-token' });
        repository.servers.set(ID, repository.servers.get(ID)!.edited({ tokenRef: ref }));

        const result = await handler.execute({ id: ID });

        expect(result.ok).toBe(true);
        expect(repository.servers.get(ID)?.lastCheck).toBeNull();
      },
    );

    it('keeps the token out of the result it shows and the check it keeps', async () => {
      const { repository, handler } = await withToken({
        ok: false,
        reason: 'The server refused the request (HTTP 401).',
      });

      const result = await handler.execute({ id: ID });

      expect(JSON.stringify(result)).not.toContain('fake-token-1');
      expect(JSON.stringify(repository.servers.get(ID)?.lastCheck)).not.toContain('fake-token-1');
    });

    it("fails the check with Studio's own reason when the token cannot be read, and contacts nothing", async () => {
      const { checker, secrets, ref, handler } = await withToken();
      secrets.values.delete(ref);

      const result = await handler.execute({ id: ID });

      expect(result.ok).toBe(false);
      expect(result.reason).toBe('Studio could not read the token of this server.');
      expect(checker.asked).toEqual([]);
    });
  });
});
