import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type ExecutionContext, Logger, NotFoundException } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiTokenCaller, HttpRequest } from '../../http-types.js';
import { ApiTokenRequestLogInterceptor } from '../api-token-request-log.interceptor.js';

const VALUE = `sat_${'a'.repeat(43)}`;
const HASH = 'b'.repeat(64);
const origin = {
  ip: '203.0.113.7',
  correlationId: 'corr-1',
  route: 'GET /api/runs/:runId',
};
const caller: ApiTokenCaller = {
  tokenId: '11111111-1111-4111-8111-111111111111',
  prefix: 'sat_abcd',
  reachesAll: true,
  origin,
};

let server: Server | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  server?.close();
  server = undefined;
});

/** Runs the interceptor in front of a real response and answers `outcome` like Nest would. */
async function call(
  apiTokenCaller: ApiTokenCaller | undefined,
  outcome: 'ok' | 'denied' | 'stream' | 'implicit',
) {
  const lines: string[] = [];
  for (const level of ['error', 'warn', 'log', 'debug', 'verbose'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
      lines.push(`${level} ${args.map((arg) => String(arg)).join(' ')}`);
    });
  }
  const interceptor = new ApiTokenRequestLogInterceptor();
  let linesWhenOpen = -1;
  server = createServer((request, response) => {
    const req = request as HttpRequest;
    req.apiTokenCaller = apiTokenCaller;
    req.headers.authorization = `Bearer ${VALUE}`;
    const context = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => response }),
    } as unknown as ExecutionContext;
    const handled =
      outcome === 'denied' ? throwError(() => new NotFoundException()) : of(undefined);
    void lastValueFrom(interceptor.intercept(context, { handle: () => handled }))
      .then(() => {
        if (outcome === 'stream') {
          response.writeHead(200, { 'Content-Type': 'text/event-stream' });
          response.write(': connected\n\n');
          // The stream stays open: the line must exist before it ends.
          setTimeout(() => response.end(), 200);
        } else if (outcome === 'implicit') {
          response.statusCode = 200;
          response.end('{}');
        } else {
          response.writeHead(200);
          response.end('{}');
        }
      })
      .catch(() => {
        response.writeHead(404);
        response.end('{}');
      });
  });
  server.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}/api/runs/xyz?secret=1`);
  if (outcome === 'stream') {
    // The first chunk has arrived, so the stream is open and not yet closed.
    const reader = response.body!.getReader();
    await reader.read();
    linesWhenOpen = lines.length;
    // Read on until the stream ends, so a line written on close would show.
    while (!(await reader.read().catch(() => ({ done: true }))).done);
    return { lines, linesWhenOpen };
  }
  await response.text().catch(() => '');
  return { lines, linesWhenOpen };
}

describe('ApiTokenRequestLogInterceptor', () => {
  it('logs one line for a successful token request, with prefix, method, route pattern, status and correlation id', async () => {
    const { lines } = await call(caller, 'ok');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe(
      'log API token request [token=sat_abcd method=GET route=/api/runs/:runId status=200 correlation=corr-1]',
    );
  });

  it('logs a stream once, when it opens', async () => {
    const { lines, linesWhenOpen } = await call(caller, 'stream');

    expect(linesWhenOpen).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('status=200');
  });

  it('logs a response written without an explicit writeHead', async () => {
    const { lines } = await call(caller, 'implicit');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('status=200');
  });

  it('logs nothing for a denied request', async () => {
    const { lines } = await call(caller, 'denied');

    expect(lines).toEqual([]);
  });

  it('logs nothing for an operator session', async () => {
    const { lines } = await call(undefined, 'ok');

    expect(lines).toEqual([]);
  });

  it('never writes the value, the hash, the query or the address', async () => {
    const { lines } = await call({ ...caller, tokenId: HASH }, 'ok');

    const text = lines.join('\n');
    for (const secret of [VALUE, HASH, 'secret=1', '203.0.113.7', 'Bearer']) {
      expect(text).not.toContain(secret);
    }
  });
});
