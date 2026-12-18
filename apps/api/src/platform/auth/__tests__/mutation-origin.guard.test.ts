import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { type ExecutionContext, HttpException, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { testConfig } from '../../../__tests__/test-config.js';
import type { HttpRequest } from '../http-types.js';
import { MutationOriginGuard } from '../mutation-origin.guard.js';
import { IS_PUBLIC } from '../public.decorator.js';

// The Origin check on mutations when an API token is claimed. Throwaway token, none committed.
const config = testConfig({ studioOrigin: 'http://studio.test' });
const guard = new MutationOriginGuard(config, new Reflector());
const API_TOKEN = `sat_${randomBytes(32).toString('base64url')}`;
const FOREIGN = { origin: 'http://evil.test', 'content-type': 'application/json' };

function status(headers: Record<string, string>, isPublic = false): number {
  class Target {
    handler() {}
  }
  const handler = Target.prototype.handler;
  if (isPublic) SetMetadata(IS_PUBLIC, true)(handler);
  const request = { method: 'POST', headers } as unknown as HttpRequest;
  const context = {
    getHandler: () => handler,
    getClass: () => Target,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  try {
    guard.canActivate(context);
    return 200;
  } catch (error) {
    if (error instanceof HttpException) return error.getStatus();
    throw error;
  }
}

describe('MutationOriginGuard with an API token claim', () => {
  it('skips the Origin check for a sat_ bearer on a route that is not Public', () => {
    expect(status({ ...FOREIGN, authorization: `Bearer ${API_TOKEN}` })).toBe(200);
  });

  it('keeps the Origin check on a Public mutation that carries a sat_ bearer', () => {
    expect(status({ ...FOREIGN, authorization: `Bearer ${API_TOKEN}` }, true)).toBe(403);
  });

  it('keeps the Origin check for a cookie with a bearer that is not a sat_ token', () => {
    const headers = { ...FOREIGN, cookie: 'studio_session=x', authorization: 'Bearer other' };
    expect(status(headers)).toBe(403);
  });

  it('lets a cookie with a junk sat_ bearer past the Origin check, to be refused with 401 by the session guard', () => {
    const headers = { ...FOREIGN, cookie: 'studio_session=x', authorization: 'Bearer sat_junk' };
    expect(status(headers)).toBe(200);
  });
});
