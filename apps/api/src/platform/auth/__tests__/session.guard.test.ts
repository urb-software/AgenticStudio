import 'reflect-metadata';
import { createHash, createSecretKey, randomBytes } from 'node:crypto';
import { type ExecutionContext, HttpException, Logger, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { testConfig } from '../../../__tests__/test-config.js';
import type { ApiTokenAuthenticator } from '../api-tokens/api-token-authenticator.js';
import type { ApiTokenDenials } from '../api-tokens/audit/api-token-denials.js';
import { ApiTokenRateLimitedError, RateLimitUnavailableError } from '../rate-limit-errors.js';
import { ApiTokenRoute } from '../api-token-route.js';
import type { HttpRequest } from '../http-types.js';
import { IS_PUBLIC } from '../public.decorator.js';
import { Reach } from '../reach.js';
import { FakeRedis } from '../api-tokens/__tests__/fake-redis.js';
import { InMemoryAuditStore } from '../api-tokens/__tests__/in-memory-audit-store.js';
import { ApiTokenDenials as RealDenials } from '../api-tokens/audit/api-token-denials.js';
import { SessionCookie } from '../session-cookie.js';
import { SessionGuard } from '../session.guard.js';
import type { SessionStore } from '../session-store.js';
import { IS_CONTROLLER_ROUTE } from '../controller-route.js';
import { IS_WORKER_ROUTE } from '../worker-route.js';

// The guard's decision table. The authenticator is a stub: its own rules are tested apart.
const WORKER = randomBytes(32).toString('base64');
const API_TOKEN = `sat_${randomBytes(32).toString('base64url')}`;
const config = testConfig({
  workerToken: createSecretKey(createHash('sha256').update(WORKER).digest()),
});
const cookie = new SessionCookie(config);
const sessions = { touch: async (id: string) => id === 'valid-session' } as unknown as SessionStore;
const REACH = Reach.listed(['11111111-1111-4111-8111-111111111111']);

const TOKEN_ID = '44444444-4444-4444-8444-444444444444';

function setup(accepts: Reach | null | Error = REACH) {
  const authenticate = vi.fn(async () => {
    if (accepts instanceof Error) throw accepts;
    return accepts === null ? null : { reach: accepts, tokenId: TOKEN_ID, prefix: 'sat_abcd' };
  });
  const diagnose = vi.fn(async () => ({ tokenId: TOKEN_ID, reason: 'revoked' as const }));
  const record = vi.fn(async (source: unknown) =>
    typeof source === 'function' ? await (source as () => Promise<unknown>)() : source,
  );
  const guard = new SessionGuard(
    new Reflector(),
    cookie,
    sessions,
    config,
    { admit: authenticate, diagnose } as unknown as ApiTokenAuthenticator,
    { record } as unknown as ApiTokenDenials,
  );
  return { guard, authenticate, diagnose, record };
}

type Route = 'session' | 'token' | 'worker' | 'controller' | 'public';

function context(route: Route, headers: Record<string, string>) {
  class Target {
    handler() {}
  }
  const handler = Target.prototype.handler;
  if (route === 'token') ApiTokenRoute('read')(Target.prototype, 'handler', { value: handler });
  if (route === 'worker') SetMetadata(IS_WORKER_ROUTE, true)(handler);
  if (route === 'controller') SetMetadata(IS_CONTROLLER_ROUTE, true)(handler);
  if (route === 'public') SetMetadata(IS_PUBLIC, true)(handler);
  const request = {
    method: 'GET',
    url: '/api/projects?x=1',
    route: { path: '/api/projects' },
    ip: '203.0.113.7',
    headers,
  } as unknown as HttpRequest;
  const setHeader = vi.fn();
  return {
    request,
    setHeader,
    context: {
      getHandler: () => handler,
      getClass: () => Target,
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader }) }),
    } as unknown as ExecutionContext,
  };
}

const bearer = (value: string) => ({ authorization: `Bearer ${value}` });
const session = { cookie: `${cookie.name}=valid-session` };

async function status(guard: SessionGuard, route: Route, headers: Record<string, string>) {
  try {
    await guard.canActivate(context(route, headers).context);
    return 200;
  } catch (error) {
    if (error instanceof HttpException) return error.getStatus();
    throw error;
  }
}

describe('SessionGuard decision table for API tokens', () => {
  it('accepts an API token on an opted-in route and records its reach', async () => {
    const { guard, authenticate } = setup();
    const { context: ctx, request } = context('token', bearer(API_TOKEN));

    expect(await guard.canActivate(ctx)).toBe(true);

    expect(authenticate).toHaveBeenCalledWith(`Bearer ${API_TOKEN}`, 'read');
    expect((request as { callerReach?: Reach }).callerReach).toBe(REACH);
  });

  it('answers 401 when the authenticator refuses the token', async () => {
    const { guard } = setup(null);
    expect(await status(guard, 'token', bearer(API_TOKEN))).toBe(401);
  });

  it('refuses an API token on a route that did not opt in, without looking it up', async () => {
    const { guard, authenticate } = setup();
    for (const route of ['session', 'worker', 'controller'] as const) {
      expect(await status(guard, route, bearer(API_TOKEN)), route).toBe(401);
    }
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('refuses a cookie together with an API token, even a valid pair', async () => {
    const { guard, authenticate } = setup();
    for (const route of ['token', 'session'] as const) {
      expect(await status(guard, route, { ...session, ...bearer(API_TOKEN) }), route).toBe(401);
    }
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('refuses the worker token on an opted-in route', async () => {
    const { guard } = setup();
    expect(await status(guard, 'token', bearer(WORKER))).toBe(401);
  });

  it('keeps the session working on an opted-in route, with reach "all"', async () => {
    const { guard, authenticate } = setup();
    const { context: ctx, request } = context('token', session);

    expect(await guard.canActivate(ctx)).toBe(true);

    expect(authenticate).not.toHaveBeenCalled();
    expect((request as { callerReach?: Reach }).callerReach?.allows('any')).toBe(true);
  });

  it('answers 401 to no credential on an opted-in route', async () => {
    const { guard } = setup();
    expect(await status(guard, 'token', {})).toBe(401);
  });

  it('still accepts the worker token on a worker route and leaves the public routes open', async () => {
    const { guard } = setup();
    expect(await status(guard, 'worker', bearer(WORKER))).toBe(200);
    expect(await status(guard, 'public', {})).toBe(200);
  });

  it('treats a malformed sat_ header as an API token, not as a session', async () => {
    const { guard } = setup();
    expect(await status(guard, 'token', { ...session, authorization: 'Bearer sat_ x' })).toBe(401);
  });
  it('answers 429 with Retry-After and logs the prefix and route when the token is over its limit', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { guard } = setup(new ApiTokenRateLimitedError(TOKEN_ID, API_TOKEN.slice(0, 8), 42));
    const { context: ctx, setHeader } = context('token', bearer(API_TOKEN));

    const error = await guard.canActivate(ctx).catch((e: unknown) => e);

    expect((error as HttpException).getStatus()).toBe(429);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '42');
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain(API_TOKEN.slice(0, 8));
    expect(line).toContain('GET /api/projects');
    expect(line).not.toContain(API_TOKEN);
    expect(line).not.toContain('x=1');
    warn.mockRestore();
  });

  it('answers 503 when the rate limit counter cannot be read', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { guard } = setup(new RateLimitUnavailableError(new Error('down')));

    expect(await status(guard, 'token', bearer(API_TOKEN))).toBe(503);
    logged.mockRestore();
  });

  it('never rate limits a session', async () => {
    const { guard, authenticate } = setup(new ApiTokenRateLimitedError(TOKEN_ID, 'sat_abcd', 5));
    expect(await status(guard, 'token', session)).toBe(200);
    expect(authenticate).not.toHaveBeenCalled();
  });

  describe('the audit of refusals', () => {
    it('records why an API token was refused, with the origin of the request', async () => {
      const { guard, diagnose, record } = setup(null);
      const { context: ctx, request } = context('token', bearer(API_TOKEN));

      await guard.canActivate(ctx).catch(() => null);

      expect(diagnose).toHaveBeenCalledWith(`Bearer ${API_TOKEN}`, 'read');
      expect(await record.mock.results[0]!.value).toEqual({ tokenId: TOKEN_ID, reason: 'revoked' });
      expect(record).toHaveBeenCalledWith(expect.any(Function), {
        ip: '203.0.113.7',
        correlationId: (request as { correlationId?: string }).correlationId,
        route: 'GET /api/projects',
      });
      expect((request as { correlationId?: string }).correlationId).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('records a route that is not open to tokens, asking for the reason without a scope', async () => {
      const { guard, diagnose, record, authenticate } = setup();

      expect(await status(guard, 'session', bearer(API_TOKEN))).toBe(401);

      expect(authenticate).not.toHaveBeenCalled();
      expect(diagnose).toHaveBeenCalledWith(`Bearer ${API_TOKEN}`, undefined);
      expect(record).toHaveBeenCalledTimes(1);
    });

    it('records a rate-limited token as rate_limited, under the same correlation id as the 429', async () => {
      const { guard, record } = setup(new ApiTokenRateLimitedError(TOKEN_ID, 'sat_abcd', 5));
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { context: ctx, request } = context('token', bearer(API_TOKEN));

      await guard.canActivate(ctx).catch(() => null);

      expect(record).toHaveBeenCalledWith(
        { tokenId: TOKEN_ID, reason: 'rate_limited' },
        expect.objectContaining({
          correlationId: (request as { correlationId?: string }).correlationId,
        }),
      );
    });

    it('records nothing for a cookie beside a token, an unreadable counter, a worker route or a success', async () => {
      const refused = setup();
      expect(await status(refused.guard, 'token', { ...session, ...bearer(API_TOKEN) })).toBe(401);
      expect(await status(refused.guard, 'worker', bearer(WORKER))).toBe(200);
      const down = setup(new RateLimitUnavailableError(new Error('down')));
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      expect(await status(down.guard, 'token', bearer(API_TOKEN))).toBe(503);
      const ok = setup();
      expect(await status(ok.guard, 'token', bearer(API_TOKEN))).toBe(200);

      for (const { record } of [refused, down, ok]) expect(record).not.toHaveBeenCalled();
    });

    it('records a sat_ bearer on a worker or controller route as route_not_open, and ignores a public route', async () => {
      const { guard, diagnose, record } = setup();

      expect(await status(guard, 'worker', bearer(API_TOKEN))).toBe(401);
      expect(await status(guard, 'controller', bearer(API_TOKEN))).toBe(401);
      expect(diagnose).toHaveBeenCalledTimes(2);
      expect(diagnose).toHaveBeenCalledWith(`Bearer ${API_TOKEN}`, undefined);
      record.mockClear();
      expect(await status(guard, 'public', bearer(API_TOKEN))).toBe(200);
      expect(record).not.toHaveBeenCalled();
    });

    it('keeps the 401, and logs neither the value nor the hash, when working out the reason fails', async () => {
      const hash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
      const store = new InMemoryAuditStore();
      const denials = new RealDenials(store, new FakeRedis().asRedis(), () => new Date());
      const guard = new SessionGuard(
        new Reflector(),
        cookie,
        sessions,
        config,
        {
          admit: async () => null,
          diagnose: async () => {
            throw new Error(`select where token_hash = '${hash}' for ${API_TOKEN}`);
          },
        } as unknown as ApiTokenAuthenticator,
        denials,
      );
      const logged: string[] = [];
      for (const level of ['error', 'warn', 'log', 'debug', 'verbose'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
          logged.push(args.map((arg) => JSON.stringify(arg)).join(' '));
        });
      }

      expect(await status(guard, 'token', bearer(API_TOKEN))).toBe(401);

      expect(logged.length).toBeGreaterThan(0);
      for (const line of logged) {
        expect(line).not.toContain(hash);
        expect(line).not.toContain(API_TOKEN);
      }
      expect(store.rows).toEqual([]);
      vi.restoreAllMocks();
    });

    it('remembers the token on the request of an admitted token, for the 404 and 429 it may meet later', async () => {
      const { guard } = setup(Reach.listed([]));
      const { context: ctx, request } = context('token', bearer(API_TOKEN));

      await guard.canActivate(ctx);

      expect((request as HttpRequest).apiTokenCaller).toMatchObject({
        tokenId: TOKEN_ID,
        prefix: 'sat_abcd',
        reachesAll: false,
        origin: { route: 'GET /api/projects' },
      });
    });
  });
});
