import { describe, expect, it } from 'vitest';
import { CallerCheck } from '../caller-check.js';
import type { ApiTokenCaller, HttpRequest } from '../http-types.js';

const check = new CallerCheck({} as never, {} as never, {} as never);
const admitted: ApiTokenCaller = {
  tokenId: 'token-1',
  prefix: 'sat_abcd',
  reachesAll: true,
  origin: { ip: '203.0.113.7', correlationId: 'corr-1', route: 'GET /api/runs' },
};

describe('CallerCheck', () => {
  it('names the API token by the id the guard admitted it with', () => {
    const request = { headers: {}, apiTokenCaller: admitted } as HttpRequest;

    expect(check.apiTokenIdOf(request)).toBe('token-1');
  });

  it('names no token for a request the guard did not admit with one', () => {
    expect(check.apiTokenIdOf({ headers: {} } as HttpRequest)).toBeUndefined();
  });
});
