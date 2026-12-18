import 'reflect-metadata';
import { createHash, createSecretKey, randomBytes } from 'node:crypto';
import { type ExecutionContext, HttpException, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { testConfig } from '../../../__tests__/test-config.js';
import type { ApiTokenAuthenticator } from '../api-tokens/api-token-authenticator.js';
import { ApiTokenRoute } from '../api-token-route.js';
import type { HttpRequest } from '../http-types.js';
import { IS_PUBLIC } from '../public.decorator.js';
import { Reach } from '../reach.js';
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

function setup(accepts: Reach | null = REACH) {
  const authenticate = vi.fn(async () => accepts);
  const guard = new SessionGuard(new Reflector(), cookie, sessions, config, {
    authenticate,
  } as unknown as ApiTokenAuthenticator);
  return { guard, authenticate };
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
  const request = { method: 'GET', headers } as unknown as HttpRequest;
  return {
    request,
    context: {
      getHandler: () => handler,
      getClass: () => Target,
      switchToHttp: () => ({ getRequest: () => request }),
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
});
