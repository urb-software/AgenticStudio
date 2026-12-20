import { describe, expect, it } from 'vitest';
import type { StreamCallers } from '../../../ports/stream-callers.js';
import { STREAMS_PER_API_TOKEN, StreamSession } from '../stream-session.js';

const settings = { maxBytes: 1, keepAliveMs: 15_000, streamsPerSession: 3, streamsTotal: 50 };

function callersOf(overrides: Partial<StreamCallers>): StreamCallers {
  return {
    idOf: () => undefined,
    isActive: () => Promise.resolve(false),
    apiTokenIdOf: () => undefined,
    isApiTokenActive: () => Promise.resolve(false),
    ...overrides,
  };
}

describe('StreamSession callers', () => {
  it('counts an API token under its own key, at 5 streams, and asks the token if it is active', async () => {
    let active = true;
    const caller = new StreamSession(
      callersOf({
        apiTokenIdOf: () => 'token-1',
        isApiTokenActive: () => Promise.resolve(active),
      }),
      settings,
    ).callerOf({});

    expect(caller.key).toBe('api-token:token-1');
    expect(caller.limit).toBe(STREAMS_PER_API_TOKEN);
    expect(STREAMS_PER_API_TOKEN).toBe(5);
    expect(await caller.isActive()).toBe(true);
    active = false;
    expect(await caller.isActive()).toBe(false);
  });

  it('counts a session under its id, at the per-session limit, and asks the session', async () => {
    const caller = new StreamSession(
      callersOf({ idOf: () => 'sid', isActive: (id) => Promise.resolve(id === 'sid') }),
      settings,
    ).callerOf({});

    expect(caller.key).toBe('session:sid');
    expect(caller.limit).toBe(3);
    expect(await caller.isActive()).toBe(true);
  });

  it('is never active for a request with neither a token nor a session', async () => {
    const caller = new StreamSession(
      callersOf({
        isActive: () => Promise.resolve(true),
        isApiTokenActive: () => Promise.resolve(true),
      }),
      settings,
    ).callerOf({});

    expect(await caller.isActive()).toBe(false);
  });

  it('checks as often as the keep-alive, which is at most 30 seconds', () => {
    expect(new StreamSession(callersOf({}), settings).checkIntervalMs).toBeLessThanOrEqual(30_000);
  });
});
