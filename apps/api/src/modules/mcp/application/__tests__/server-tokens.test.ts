import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SecretNotFoundError } from '../../../../platform/secrets/index.js';
import { McpServerToken } from '../../domain/value-objects/mcp-server-token.js';
import { InMemorySecretStore } from '../ports/__tests__/in-memory-secret-store.js';
import { MCP_SERVER_TOKEN_SECRET_OWNER, ServerTokens } from '../server-tokens.js';

const TOKEN = McpServerToken.of('fake-token-1');

describe('ServerTokens', () => {
  it('keeps a token in the secret store under the registry owner label and reads it back', async () => {
    const secrets = new InMemorySecretStore();
    const tokens = new ServerTokens(secrets);

    const ref = await tokens.keep(TOKEN);

    expect(secrets.owners.get(ref)).toBe(MCP_SERVER_TOKEN_SECRET_OWNER);
    expect(MCP_SERVER_TOKEN_SECRET_OWNER).toBe('mcp.server-token');
    expect(await tokens.read(ref)).toBe('fake-token-1');
  });

  it('discards a token, and nothing for none', async () => {
    const secrets = new InMemorySecretStore();
    const tokens = new ServerTokens(secrets);
    const ref = await tokens.keep(TOKEN);

    await tokens.discard(ref);
    await tokens.discard(null);

    expect(secrets.values.size).toBe(0);
  });

  it('never throws when a discard fails, and never logs the token', async () => {
    const secrets = new InMemorySecretStore();
    const tokens = new ServerTokens(secrets);
    const ref = await tokens.keep(TOKEN);
    secrets.failWith = new Error('the store said fake-token-1');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await expect(tokens.discard(ref)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).not.toContain('fake-token-1');
    warn.mockRestore();
  });

  it('reads a token that is gone as an error of its own class', async () => {
    const tokens = new ServerTokens(new InMemorySecretStore());

    await expect(tokens.read('5b4d0e3a-6f7c-4d8e-9f9a-0b1c2d3e4f5a')).rejects.toThrow(
      SecretNotFoundError,
    );
  });
});
