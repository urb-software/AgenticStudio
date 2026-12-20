import { type ExecutionContext, HttpException, NotFoundException } from '@nestjs/common';
import { defer, lastValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { ApiTokenCaller, HttpRequest } from '../../../http-types.js';
import { ApiTokenCallerAuditInterceptor } from '../api-token-caller-audit.interceptor.js';
import type { ApiTokenDenials } from '../api-token-denials.js';
import { recordReachDenial } from '../../../reach-denials.js';

const TOKEN = '11111111-1111-4111-8111-111111111111';
const origin = { ip: '203.0.113.7', correlationId: 'corr', route: 'GET /api/runs/:runId' };
const listed: ApiTokenCaller = { tokenId: TOKEN, prefix: 'sat_abcd', reachesAll: false, origin };
const all: ApiTokenCaller = { tokenId: TOKEN, prefix: 'sat_abcd', reachesAll: true, origin };

const PROJECT = '22222222-2222-4222-8222-222222222222';

function run(caller: ApiTokenCaller | undefined, outcome: () => unknown) {
  const record = vi.fn(async () => {});
  const interceptor = new ApiTokenCallerAuditInterceptor({ record } as unknown as ApiTokenDenials);
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ apiTokenCaller: caller }) as HttpRequest }),
  } as unknown as ExecutionContext;
  const handle = () =>
    new Promise<unknown>((resolve) => {
      const result = defer(() => {
        try {
          return of(outcome());
        } catch (error) {
          return throwError(() => error);
        }
      });
      resolve(lastValueFrom(interceptor.intercept(context, { handle: () => result })));
    });
  return { record, handle };
}

describe('ApiTokenCallerAuditInterceptor', () => {
  it('records a 404 marked as a reach denial as outside reach, with the Project id', async () => {
    const error = new NotFoundException();
    const { record, handle } = run(listed, () => {
      recordReachDenial(PROJECT);
      throw error;
    });

    await expect(handle()).rejects.toBe(error);

    expect(record).toHaveBeenCalledWith(
      { tokenId: TOKEN, reason: 'outside_reach', projectId: PROJECT },
      origin,
    );
  });

  it('records outside_reach with no Project id when the denied id is not a UUID', async () => {
    const { record, handle } = run(listed, () => {
      recordReachDenial('not-a-uuid');
      throw new NotFoundException();
    });

    await expect(handle()).rejects.toBeInstanceOf(NotFoundException);

    expect(record).toHaveBeenCalledWith({ tokenId: TOKEN, reason: 'outside_reach' }, origin);
  });

  it('rethrows at once, without waiting for the audit write, and survives a failing write', async () => {
    const error = new NotFoundException();
    const record = vi.fn(() => new Promise<void>(() => {}));
    const interceptor = new ApiTokenCallerAuditInterceptor({
      record,
    } as unknown as ApiTokenDenials);
    const context = {
      switchToHttp: () => ({ getRequest: () => ({ apiTokenCaller: listed }) as HttpRequest }),
    } as unknown as ExecutionContext;
    const handler = {
      handle: () =>
        defer(() => {
          recordReachDenial(PROJECT);
          return throwError(() => error);
        }),
    };

    await expect(lastValueFrom(interceptor.intercept(context, handler))).rejects.toBe(error);
    expect(record).toHaveBeenCalledTimes(1);

    record.mockImplementation(() => Promise.reject(new Error('down')));
    await expect(lastValueFrom(interceptor.intercept(context, handler))).rejects.toBe(error);
  });

  it('records nothing for a genuine 404 that carries no reach marker', async () => {
    const { record, handle } = run(listed, () => {
      throw new NotFoundException();
    });

    await expect(handle()).rejects.toBeInstanceOf(NotFoundException);
    expect(record).not.toHaveBeenCalled();
  });

  it('does not record a 404 for a token that reaches every Project', async () => {
    const { record, handle } = run(all, () => {
      throw new NotFoundException();
    });

    await expect(handle()).rejects.toBeInstanceOf(NotFoundException);
    expect(record).not.toHaveBeenCalled();
  });

  it('records a 429 from the stream cap', async () => {
    const { record, handle } = run(all, () => {
      throw new HttpException('Too many', 429);
    });

    await expect(handle()).rejects.toBeInstanceOf(HttpException);

    expect(record).toHaveBeenCalledWith({ tokenId: TOKEN, reason: 'too_many_streams' }, origin);
  });

  it('records nothing for a success, another error or a caller that is no token', async () => {
    const success = run(listed, () => 'ok');
    await expect(success.handle()).resolves.toBe('ok');
    const other = run(listed, () => {
      throw new HttpException('Conflict', 409);
    });
    await expect(other.handle()).rejects.toBeInstanceOf(HttpException);
    const session = run(undefined, () => {
      throw new NotFoundException();
    });
    await expect(session.handle()).rejects.toBeInstanceOf(NotFoundException);

    for (const { record } of [success, other, session]) expect(record).not.toHaveBeenCalled();
  });
});
