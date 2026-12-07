import { describe, expect, it } from 'vitest';
import { SweepOrphanedServerTokensHandler } from '../../../application/features/sweep-orphaned-server-tokens/handler.js';
import { InMemorySecretStore } from '../../../application/ports/__tests__/in-memory-secret-store.js';
import { MCP_SERVER_TOKEN_SECRET_OWNER } from '../../../application/server-tokens.js';
import { InMemoryMcpServerRepository } from '../../../domain/repositories/__tests__/in-memory-mcp-server-repository.js';
import { ServerTokenSweepScheduler } from '../server-token-sweep.js';

describe('ServerTokenSweepScheduler', () => {
  async function setUp() {
    const secrets = new InMemorySecretStore();
    const ref = await secrets.put('t', { owner: MCP_SERVER_TOKEN_SECRET_OWNER });
    secrets.now = 2 * 60 * 60 * 1000;
    const handler = new SweepOrphanedServerTokensHandler(
      new InMemoryMcpServerRepository(),
      secrets,
    );
    return {
      secrets,
      ref,
      scheduler: new ServerTokenSweepScheduler(handler, { intervalMs: 1000 }),
    };
  }

  it('deletes a leftover token at a tick', async () => {
    const { secrets, ref, scheduler } = await setUp();

    await scheduler.tick();

    expect(secrets.values.has(ref)).toBe(false);
  });

  it('lets one pass run at a time', async () => {
    const { scheduler } = await setUp();
    let calls = 0;
    let release: () => void = () => undefined;
    const slow = {
      execute: () => {
        calls += 1;
        return new Promise<{ deleted: number }>((resolve) => {
          release = () => resolve({ deleted: 0 });
        });
      },
    } as unknown as SweepOrphanedServerTokensHandler;
    const guarded = new ServerTokenSweepScheduler(slow, { intervalMs: 1000 });

    const first = guarded.tick();
    await guarded.tick();
    release();
    await first;

    expect(calls).toBe(1);
    await scheduler.tick();
  });

  it('does not throw when the pass fails', async () => {
    const failing = {
      execute: () => Promise.reject(new Error('boom')),
    } as unknown as SweepOrphanedServerTokensHandler;

    await expect(
      new ServerTokenSweepScheduler(failing, { intervalMs: 1000 }).tick(),
    ).resolves.toBeUndefined();
  });
});
