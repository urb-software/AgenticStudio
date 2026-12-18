import 'reflect-metadata';
import { createHash, createSecretKey, randomBytes } from 'node:crypto';
import {
  type DynamicModule,
  type ExecutionContext,
  HttpException,
  RequestMethod,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { API_TOKEN_ROUTE_SCOPE } from '../platform/auth/api-token-route.js';
import { ApiTokenAuthenticator } from '../platform/auth/api-tokens/api-token-authenticator.js';
import { InMemoryApiTokenStore } from '../platform/auth/api-tokens/__tests__/in-memory-api-token-store.js';
import type { ApiTokenRateLimiter } from '../platform/auth/api-tokens/api-token-rate-limiter.js';
import type { ApiTokenDenials } from '../platform/auth/api-tokens/audit/api-token-denials.js';
import { hashApiTokenValue } from '../platform/auth/api-tokens/api-token-value.js';
import { IS_CONTROLLER_ROUTE } from '../platform/auth/controller-route.js';
import type { HttpRequest } from '../platform/auth/http-types.js';
import { IS_PUBLIC } from '../platform/auth/public.decorator.js';
import { MutationOriginGuard } from '../platform/auth/mutation-origin.guard.js';
import { SessionCookie } from '../platform/auth/session-cookie.js';
import { SessionGuard } from '../platform/auth/session.guard.js';
import { SessionStore } from '../platform/auth/session-store.js';
import { IS_WORKER_ROUTE } from '../platform/auth/worker-route.js';
import { testConfig } from './test-config.js';

// Throwaway tokens generated per run; none is committed.
const WORKER_TOKEN = randomBytes(32).toString('base64');
const CONTROLLER_TOKEN = randomBytes(32).toString('base64');
const API_TOKEN = `sat_${randomBytes(32).toString('base64url')}`;
const UNKNOWN_API_TOKEN = `sat_${randomBytes(32).toString('base64url')}`;
const digest = (token: string) => createSecretKey(createHash('sha256').update(token).digest());

const config = testConfig({
  workerToken: digest(WORKER_TOKEN),
  controllerToken: digest(CONTROLLER_TOKEN),
  apiTokensEnabled: true,
});
const cookie = new SessionCookie(config);
const sessions = { touch: async (id: string) => id === 'valid-session' } as unknown as SessionStore;
const reflector = new Reflector();
const tokenStore = new InMemoryApiTokenStore();
await tokenStore.createIfAllowed(
  {
    name: 'matrix',
    prefix: API_TOKEN.slice(0, 8),
    tokenHash: hashApiTokenValue(API_TOKEN),
    scope: 'read',
    allProjects: true,
    projectIds: [],
    expiresAt: new Date(Date.now() + 86_400_000),
  },
  new Date(),
  20,
);
const apiTokens = new ApiTokenAuthenticator(tokenStore, config, () => new Date(), {
  hit: async () => ({ allowed: true }),
} as unknown as ApiTokenRateLimiter);
const denials = { record: async () => {} } as unknown as ApiTokenDenials;
const sessionGuard = new SessionGuard(reflector, cookie, sessions, config, apiTokens, denials);
const originGuard = new MutationOriginGuard(config, reflector);

type Controller = new (...args: never[]) => object;
type Kind = 'controller' | 'worker' | 'operator';

interface Route {
  label: string;
  kind: Kind;
  method: string;
  controller: Controller;
  handler: (...args: never[]) => unknown;
  /** The scope an API token needs here; set only on a route that opted in. */
  apiScope: string | undefined;
}

function flag(key: symbol, handler: object, controller: object): boolean {
  const onMethod: unknown = Reflect.getMetadata(key, handler);
  return (onMethod ?? Reflect.getMetadata(key, controller)) === true;
}

function scopeOf(handler: object, controller: object): string | undefined {
  const scope: unknown =
    Reflect.getMetadata(API_TOKEN_ROUTE_SCOPE, handler) ??
    Reflect.getMetadata(API_TOKEN_ROUTE_SCOPE, controller);
  return typeof scope === 'string' ? scope : undefined;
}

function controllersOf(entry: unknown): Controller[] {
  if (typeof entry === 'function') {
    const declared: unknown = Reflect.getMetadata('controllers', entry);
    return Array.isArray(declared) ? (declared as Controller[]) : [];
  }
  if (typeof entry === 'object' && entry !== null && 'module' in entry) {
    const dynamic = entry as DynamicModule;
    return [...controllersOf(dynamic.module), ...((dynamic.controllers ?? []) as Controller[])];
  }
  return [];
}

/** Every controller of every module the composition root imports, platform ones included. */
function allRoutes(): Route[] {
  const controllers = (AppModule.register(testConfig()).imports ?? []).flatMap(controllersOf);
  return controllers.flatMap((controller) => {
    const base = String(Reflect.getMetadata('path', controller));
    return Object.getOwnPropertyNames(controller.prototype).flatMap((name) => {
      const handler = (controller.prototype as Record<string, unknown>)[name];
      if (typeof handler !== 'function') return [];
      const method: unknown = Reflect.getMetadata('method', handler);
      if (typeof method !== 'number') return [];
      if (flag(IS_PUBLIC, handler, controller)) return [];
      const kind: Kind = flag(IS_CONTROLLER_ROUTE, handler, controller)
        ? 'controller'
        : flag(IS_WORKER_ROUTE, handler, controller)
          ? 'worker'
          : 'operator';
      const path = `/api/${base}/${String(Reflect.getMetadata('path', handler))}`
        .replace(/\/+/g, '/')
        .replace(/\/$/, '');
      const verb = RequestMethod[method]!;
      return [
        {
          label: `${verb} ${path}`,
          kind,
          method: verb,
          controller,
          handler: handler as Route['handler'],
          apiScope: scopeOf(handler, controller),
        },
      ];
    });
  });
}

type Credential =
  'controller token' | 'worker token' | 'api token' | 'unknown api token' | 'session' | 'nothing';

const CREDENTIAL_HEADERS: Record<Credential, Record<string, string>> = {
  'controller token': { authorization: `Bearer ${CONTROLLER_TOKEN}` },
  'worker token': { authorization: `Bearer ${WORKER_TOKEN}` },
  // Valid and switched on: only a route that opted in accepts it, every other answers 401.
  'api token': { authorization: `Bearer ${API_TOKEN}` },
  'unknown api token': { authorization: `Bearer ${UNKNOWN_API_TOKEN}` },
  session: { cookie: `${cookie.name}=valid-session`, origin: config.studioOrigin },
  nothing: {},
};

const ACCEPTED: Record<Kind, Credential> = {
  controller: 'controller token',
  worker: 'worker token',
  operator: 'session',
};

async function outcome(
  route: Route,
  credential: Credential,
  extraHeaders: Record<string, string> = {},
): Promise<number> {
  const request = {
    method: route.method,
    ip: '203.0.113.7',
    headers: {
      'content-type': 'application/json',
      ...CREDENTIAL_HEADERS[credential],
      ...extraHeaders,
    },
  } as unknown as HttpRequest;
  const context = {
    getHandler: () => route.handler,
    getClass: () => route.controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  try {
    originGuard.canActivate(context);
    await sessionGuard.canActivate(context);
    return 200;
  } catch (error) {
    if (error instanceof HttpException) return error.getStatus();
    throw error;
  }
}

describe('token matrix over every route', () => {
  const routes = allRoutes();
  const controllerRoutes = routes.filter((route) => route.kind === 'controller');

  it('finds controller, worker and operator routes, platform ones included', () => {
    expect(routes.some((route) => route.label.includes('/api/auth/'))).toBe(true);
    expect(new Set(routes.map((route) => route.kind))).toEqual(
      new Set(['controller', 'worker', 'operator']),
    );
    expect(controllerRoutes.length).toBeGreaterThanOrEqual(4);
  });

  it('marks exactly the routes under /api/controller/ as controller routes', () => {
    for (const route of routes) {
      expect(route.kind === 'controller', route.label).toBe(
        route.label.includes(' /api/controller/'),
      );
    }
  });

  it.each(['controller', 'worker', 'operator'] as const)(
    'answers a %s route only to its own credential',
    async (kind) => {
      for (const route of routes.filter((candidate) => candidate.kind === kind)) {
        for (const credential of Object.keys(CREDENTIAL_HEADERS) as Credential[]) {
          const status = await outcome(route, credential);
          const apiToken = credential === 'api token' && route.apiScope !== undefined;
          if (credential === ACCEPTED[kind] || apiToken) {
            expect(status, `${route.label} with ${credential}`).toBe(200);
          } else if (credential.includes('api token')) {
            expect(status, `${route.label} with ${credential}`).toBe(401);
          } else {
            expect([401, 403], `${route.label} with ${credential}`).toContain(status);
          }
        }
      }
    },
  );

  it('opts in exactly the read endpoints to API tokens, each with the read scope', () => {
    expect(
      routes
        .filter((route) => route.apiScope !== undefined)
        .map((route) => `${route.label} ${route.apiScope}`)
        .sort(),
    ).toEqual(
      [
        'GET /api/agents',
        'GET /api/projects',
        'GET /api/projects/:id',
        'GET /api/projects/:id/preview',
        'GET /api/projects/:id/runs',
        'GET /api/runs',
        'GET /api/runs/:runId',
        'GET /api/runs/:runId/events',
        'GET /api/runs/:runId/events/stream',
        'GET /api/skills',
        'GET /api/workflows',
        'GET /api/workflows/:name',
      ]
        .map((label) => `${label} read`)
        .sort(),
    );
    for (const route of routes.filter((candidate) => candidate.apiScope !== undefined)) {
      expect(route.kind, route.label).toBe('operator');
    }
  });

  it('opts in no route that changes something: only GET routes take an API token', () => {
    const optedIn = routes.filter((route) => route.apiScope !== undefined);
    expect(optedIn.length).toBeGreaterThan(0);
    expect(optedIn.filter((route) => route.method !== 'GET').map((route) => route.label)).toEqual(
      [],
    );
  });

  it('refuses a cookie together with an API token on every route, an opted-in one included', async () => {
    for (const route of routes) {
      const both = { cookie: `${cookie.name}=valid-session`, origin: config.studioOrigin };
      expect(await outcome(route, 'api token', both), route.label).toBe(401);
    }
  });

  it('answers an unknown token like a missing credential on an opted-in route', async () => {
    for (const route of routes.filter((candidate) => candidate.apiScope !== undefined)) {
      expect(await outcome(route, 'unknown api token'), route.label).toBe(401);
      expect(await outcome(route, 'nothing'), route.label).toBe(401);
    }
  });

  // Never through an API token: each is pinned by name, so a later opt-in on one of them fails
  // here (merge, secrets and Deploy keys, Environment files, Preview settings, token management,
  // definitions, GitHub Issue reads, MCP servers, Project settings, Run content beyond the log).
  const NEVER_THROUGH_A_TOKEN = [
    'POST /api/runs/:runId/merge',
    'POST /api/runs/:runId/merge-review',
    'POST /api/runs/:runId/pull-request/close',
    'PUT /api/projects/:id/merge-method',
    'POST /api/projects/:id/repository',
    'POST /api/projects/:id/repository/verify',
    'DELETE /api/projects/:id/repository',
    'POST /api/mcp/servers',
    'PATCH /api/mcp/servers/:id',
    'DELETE /api/mcp/servers/:id',
    'POST /api/mcp/servers/:id/check',
    'GET /api/mcp/servers',
    'GET /api/projects/:id/mcp-servers',
    'PUT /api/projects/:id/mcp-servers',
    'GET /api/projects/:id/issues',
    'GET /api/projects/:id/issues/:number',
    'GET /api/projects/:id/repository',
    'POST /api/projects/:id/repository/fetch',
    'PUT /api/projects/:id/default-agent',
    'POST /api/projects',
    'GET /api/previews',
    'GET /api/projects/:id/preview/builds/:buildId/events',
    'POST /api/projects/:id/preview/builds',
    'POST /api/projects/:id/preview/stop',
    'POST /api/projects/:id/preview/reset-data',
    'POST /api/runs/:runId/pull-request/review-comments/load',
    'GET /api/runs/:runId/merge-review',
    'GET /api/runs/:runId/diff',
    'GET /api/runs/:runId/diff/file',
    'GET /api/runs/:runId/merge-review/file',
    'GET /api/runs/:runId/pull-request/review-comments',
    'GET /api/runs/:runId/steps',
    'GET /api/runs/summary',
    'GET /api/agents/:name',
    'GET /api/skills/:name',
    'GET /api/projects/:id/run-agents',
    'GET /api/agent-worker',
    'GET /api/providers',
    'GET /api/projects/:id/environment-file',
    'PUT /api/projects/:id/environment-file',
    'DELETE /api/projects/:id/environment-file',
    'PUT /api/projects/:id/preview/settings',
    'DELETE /api/projects/:id/preview/settings',
    'GET /api/api-tokens',
    'GET /api/api-tokens/:id/history',
    'POST /api/api-tokens',
    'POST /api/api-tokens/:id/revoke',
    'POST /api/api-tokens/revoke-all',
    'POST /api/agents/definitions-repository/draft/publish',
    'PUT /api/agents/definitions-repository/draft/files',
    'POST /api/agents/definitions-repository/draft/files/move',
    'POST /api/agents/definitions-repository/draft/files/revert',
    'DELETE /api/agents/definitions-repository/draft/files',
    'DELETE /api/agents/definitions-repository/draft',
  ];
  // Never-list routes that no endpoint serves today: a new one must be pinned above.
  const NOT_SERVED_TODAY = (label: string) =>
    label === 'DELETE /api/projects/:id' || /passw/i.test(label);

  it.each(NEVER_THROUGH_A_TOKEN)('refuses every API token on %s', async (label) => {
    const route = routes.find((candidate) => candidate.label === label);
    expect(route, `${label} exists`).toBeDefined();
    expect(route!.apiScope).toBeUndefined();
    expect(await outcome(route!, 'api token')).toBe(401);
  });

  it('serves no route that deletes a Project or sets a Preview password', () => {
    expect(routes.filter((route) => NOT_SERVED_TODAY(route.label))).toEqual([]);
  });

  it('answers 401 on every controller route to the worker token, a session or nothing', async () => {
    for (const route of controllerRoutes) {
      for (const credential of ['worker token', 'session', 'nothing'] as const) {
        expect(await outcome(route, credential), `${route.label} with ${credential}`).toBe(401);
      }
    }
  });

  it('answers the routes that pass a Checkpoint to a session only, never to the worker token', async () => {
    const checkpoint = routes.filter((route) => route.label.includes('/checkpoint/'));
    expect(checkpoint.map((route) => route.label).sort()).toEqual([
      'POST /api/runs/:runId/checkpoint/continue',
      'POST /api/runs/:runId/checkpoint/stop',
    ]);
    for (const route of checkpoint) {
      expect(route.kind).toBe('operator');
      for (const credential of ['worker token', 'controller token', 'nothing'] as const) {
        expect([401, 403], `${route.label} with ${credential}`).toContain(
          await outcome(route, credential),
        );
      }
      expect(await outcome(route, 'session')).toBe(200);
    }
  });

  it('gives the agent worker no route that names a Checkpoint', () => {
    const worker = routes.filter((route) => route.kind === 'worker');
    expect(worker.length).toBeGreaterThan(0);
    expect(worker.filter((route) => /checkpoint/i.test(route.label))).toEqual([]);
  });

  it('answers the publish route, the write to a Repository, to a session only', async () => {
    const publish = routes.find(
      (route) => route.label === 'POST /api/agents/definitions-repository/draft/publish',
    );
    expect(publish?.kind).toBe('operator');
    for (const credential of ['worker token', 'controller token', 'nothing'] as const) {
      expect([401, 403], `publish with ${credential}`).toContain(
        await outcome(publish!, credential),
      );
    }
    expect(await outcome(publish!, 'session')).toBe(200);
    // A session without the Studio Origin is refused too: a publish is a mutation.
    const request = {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `${cookie.name}=valid-session` },
    } as unknown as HttpRequest;
    const context = {
      getHandler: () => publish!.handler,
      getClass: () => publish!.controller,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    expect(() => originGuard.canActivate(context)).toThrow(HttpException);
  });

  it('answers the routes that create, list and revoke API tokens to a session only', async () => {
    const tokenRoutes = routes.filter((route) => route.label.includes(' /api/api-tokens'));
    expect(tokenRoutes.map((route) => route.label).sort()).toEqual([
      'GET /api/api-tokens',
      'GET /api/api-tokens/:id/history',
      'POST /api/api-tokens',
      'POST /api/api-tokens/:id/revoke',
      'POST /api/api-tokens/revoke-all',
    ]);
    for (const route of tokenRoutes) {
      expect(route.kind).toBe('operator');
      expect(await outcome(route, 'api token'), `${route.label} with an API token`).toBe(401);
      for (const credential of ['worker token', 'controller token', 'nothing'] as const) {
        expect([401, 403], `${route.label} with ${credential}`).toContain(
          await outcome(route, credential),
        );
      }
      expect(await outcome(route, 'session')).toBe(200);
    }
  });

  it('has no route that edits or deletes an audit row: the token routes only create, read and revoke', () => {
    const tokenRoutes = routes.filter((route) => route.label.includes(' /api/api-tokens'));
    expect(
      tokenRoutes.filter((route) => ['PUT', 'PATCH', 'DELETE'].includes(route.method)),
    ).toEqual([]);
    expect(
      tokenRoutes.filter((route) => route.label.includes('history')).map((route) => route.label),
    ).toEqual(['GET /api/api-tokens/:id/history']);
  });

  it('fails closed on controller routes while no controller token is configured', async () => {
    const closed = new SessionGuard(reflector, cookie, sessions, testConfig(), apiTokens, denials);
    const route = controllerRoutes[0]!;
    const request = {
      method: route.method,
      headers: CREDENTIAL_HEADERS['controller token'],
    } as unknown as HttpRequest;
    const context = {
      getHandler: () => route.handler,
      getClass: () => route.controller,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    await expect(closed.canActivate(context)).rejects.toMatchObject({ status: 401 });
  });
});
