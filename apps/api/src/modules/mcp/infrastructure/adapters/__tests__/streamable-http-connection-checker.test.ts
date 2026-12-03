import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StreamableHttpConnectionChecker } from '../streamable-http-connection-checker.js';

// The checker connects to `https://mcp.test/...`; the injected fetch sends that to an in-process
// server, so the stored address stays https and production code has no way to allow http.
const ADDRESS = 'https://mcp.test/mcp';

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: { method?: string; id?: number; params?: { cursor?: string } } | null;
}

type Respond = (
  request: IncomingMessage,
  response: ServerResponse,
  seen: Seen,
) => void | Promise<void>;

describe('StreamableHttpConnectionChecker', () => {
  let server: Server;
  let origin: string;
  let seen: Seen[];
  let respond: Respond;

  const rewriting = (): typeof fetch => (input, init) =>
    fetch(String(input).replace('https://mcp.test', origin), init);

  const checker = (
    settings: ConstructorParameters<typeof StreamableHttpConnectionChecker>[0] = {},
  ) => new StreamableHttpConnectionChecker({ fetch: rewriting(), ...settings });

  beforeEach(async () => {
    seen = [];
    respond = () => undefined;
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const entry: Seen = {
          method: request.method ?? '',
          url: request.url ?? '',
          headers: request.headers,
          body: text ? (JSON.parse(text) as Seen['body']) : null,
        };
        seen.push(entry);
        void Promise.resolve(respond(request, response, entry)).catch(() => response.destroy());
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const json = (response: ServerResponse, body: unknown, headers: Record<string, string> = {}) => {
    response.writeHead(200, { 'content-type': 'application/json', ...headers });
    response.end(JSON.stringify(body));
  };
  const rpc = (id: number | undefined, result: unknown) => ({ jsonrpc: '2.0', id, result });

  /** A well-behaved server: answers the three calls; `tools` per page, keyed by cursor. */
  function wellBehaved(
    pages: Record<string, { tools: unknown[]; nextCursor?: string }>,
    options: { sse?: boolean; session?: string } = {},
  ): Respond {
    return (_request, response, entry) => {
      const headers: Record<string, string> = options.session
        ? { 'mcp-session-id': options.session }
        : {};
      if (entry.method === 'DELETE') {
        response.writeHead(204).end();
        return;
      }
      const method = entry.body?.method;
      if (method === 'notifications/initialized') {
        response.writeHead(202).end();
        return;
      }
      const result =
        method === 'initialize'
          ? { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'x' } }
          : (pages[entry.body?.params?.cursor ?? ''] ?? { tools: [] });
      const message = rpc(entry.body?.id, result);
      if (options.sse) {
        response.writeHead(200, { 'content-type': 'text/event-stream', ...headers });
        response.end(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
      } else {
        json(response, message, headers);
      }
    };
  }

  it('lists the tools a server answers with as JSON, in the order of the protocol', async () => {
    respond = wellBehaved({
      '': { tools: [{ name: 'search', description: 'Looks things up', inputSchema: {} }] },
    });

    const outcome = await checker().check(ADDRESS);

    expect(outcome).toEqual({
      ok: true,
      tools: [{ name: 'search', description: 'Looks things up' }],
    });
    expect(seen.map((call) => call.body?.method)).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/list',
    ]);
    expect(seen[0]?.headers.accept).toContain('application/json');
    expect(seen[0]?.headers.accept).toContain('text/event-stream');
    expect(seen.every((call) => call.url === '/mcp')).toBe(true);
  });

  it('reads an answer sent as a text/event-stream', async () => {
    respond = wellBehaved({ '': { tools: [{ name: 'a', description: 'b' }] } }, { sse: true });

    expect(await checker().check(ADDRESS)).toEqual({
      ok: true,
      tools: [{ name: 'a', description: 'b' }],
    });
  });

  it('skips messages in an event stream that are not the answer', async () => {
    respond = (_request, response, entry) => {
      if (entry.method === 'DELETE' || entry.body?.method === 'notifications/initialized') {
        response.writeHead(202).end();
        return;
      }
      const answer =
        entry.body?.method === 'initialize'
          ? rpc(entry.body.id, { protocolVersion: '2025-06-18' })
          : rpc(entry.body?.id, { tools: [{ name: 'late' }] });
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write(': comment\n\n');
      response.write('data: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\n');
      response.write('data: not json\n\n');
      response.end(`data: ${JSON.stringify(answer)}\n\n`);
    };

    expect(await checker().check(ADDRESS)).toEqual({
      ok: true,
      tools: [{ name: 'late', description: '' }],
    });
  });

  it('carries the session id and ends the session at the end', async () => {
    respond = wellBehaved({ '': { tools: [] } }, { session: 'abc-123' });

    await checker().check(ADDRESS);
    await vi.waitFor(() => expect(seen).toHaveLength(4));

    const [initialize, ...later] = seen;
    expect(initialize?.headers['mcp-session-id']).toBeUndefined();
    expect(later.map((call) => call.headers['mcp-session-id'])).toEqual([
      'abc-123',
      'abc-123',
      'abc-123',
    ]);
    expect(later.map((call) => call.headers['mcp-protocol-version'])).toEqual([
      '2025-06-18',
      '2025-06-18',
      '2025-06-18',
    ]);
    await vi.waitFor(() => expect(seen.at(-1)?.method).toBe('DELETE'));
  });

  it('still answers when the session cannot be ended', async () => {
    const answer = wellBehaved(
      { '': { tools: [{ name: 'a', description: '' }] } },
      { session: 's' },
    );
    respond = (request, response, entry) =>
      entry.method === 'DELETE' ? void response.destroy() : answer(request, response, entry);

    expect(await checker().check(ADDRESS)).toMatchObject({ ok: true });
  });

  it('keeps the tools when the server never answers the session DELETE', async () => {
    const answer = wellBehaved(
      { '': { tools: [{ name: 'a', description: '' }] } },
      { session: 's' },
    );
    respond = (request, response, entry) =>
      entry.method === 'DELETE' ? new Promise(() => undefined) : answer(request, response, entry);

    const started = Date.now();
    const outcome = await checker({ timeoutMs: 3000, deleteTimeoutMs: 100 }).check(ADDRESS);

    expect(outcome).toEqual({ ok: true, tools: [{ name: 'a', description: '' }] });
    expect(Date.now() - started).toBeLessThan(1500);
    await vi.waitFor(() => expect(seen.at(-1)?.method).toBe('DELETE'));
  });

  it('answers as soon as the answer is in an event stream the server leaves open', async () => {
    respond = (_request, response, entry) => {
      if (entry.method === 'DELETE' || entry.body?.method === 'notifications/initialized') {
        response.writeHead(202).end();
        return;
      }
      const answer =
        entry.body?.method === 'initialize'
          ? rpc(entry.body.id, { protocolVersion: '2025-06-18' })
          : rpc(entry.body?.id, { tools: [{ name: 'open', description: 'd' }] });
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write(`data: ${JSON.stringify(answer)}\n\n`);
    };

    const outcome = await checker({ timeoutMs: 3000 }).check(ADDRESS);

    expect(outcome).toEqual({ ok: true, tools: [{ name: 'open', description: 'd' }] });
  });

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])(
    'answers when the %s that ends the answer event arrives in a chunk of its own',
    async (_n, eol) => {
      respond = async (_request, response, entry) => {
        if (entry.method === 'DELETE' || entry.body?.method === 'notifications/initialized') {
          response.writeHead(202).end();
          return;
        }
        const message =
          entry.body?.method === 'initialize'
            ? rpc(entry.body.id, { protocolVersion: '2025-06-18' })
            : rpc(entry.body?.id, { tools: [{ name: 'split', description: '' }] });
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.write(`data: ${JSON.stringify(message)}${eol}`);
        await new Promise((resolve) => setTimeout(resolve, 40));
        response.write(eol);
      };

      const outcome = await checker({ timeoutMs: 3000 }).check(ADDRESS);

      expect(outcome).toEqual({ ok: true, tools: [{ name: 'split', description: '' }] });
    },
  );

  it('does not parse a stream of many small notifications over and over', async () => {
    respond = (_request, response, entry) => {
      if (entry.method === 'DELETE' || entry.body?.method === 'notifications/initialized') {
        response.writeHead(202).end();
        return;
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      const note = 'data: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\n';
      response.write(note.repeat(3000));
      const message =
        entry.body?.method === 'initialize'
          ? rpc(entry.body.id, { protocolVersion: '2025-06-18' })
          : rpc(entry.body?.id, { tools: [] });
      response.write(`data: ${JSON.stringify(message)}\n\n`);
    };
    const parse = vi.spyOn(JSON, 'parse');

    const outcome = await checker({ timeoutMs: 5000 }).check(ADDRESS);
    const calls = parse.mock.calls.length;
    parse.mockRestore();

    expect(outcome).toEqual({ ok: true, tools: [] });
    // Two answers and 3000 notifications each, parsed once; the requests' own bodies add a few.
    expect(calls).toBeLessThan(6100);
  });

  it('stops following the pages at an empty cursor or one that is too long', async () => {
    for (const cursor of ['', 'c'.repeat(2049)]) {
      seen = [];
      respond = wellBehaved({
        '': { tools: [{ name: 'first', description: '' }], nextCursor: cursor },
        ...(cursor ? { [cursor]: { tools: [{ name: 'second', description: '' }] } } : {}),
      });

      const outcome = await checker().check(ADDRESS);

      expect(outcome.ok && outcome.tools.map((tool) => tool.name)).toEqual(['first']);
      expect(seen.filter((call) => call.body?.method === 'tools/list')).toHaveLength(1);
    }
  });

  it('fails at the time limit when a body trickles in under the size limit', async () => {
    respond = (_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      const timer = setInterval(() => response.write(' '), 10);
      response.on('close', () => clearInterval(timer));
    };

    const outcome = await checker({ timeoutMs: 200 }).check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/timed out/i) });
  });

  it('fails at the time limit even when the fetch ignores the abort signal', async () => {
    const deaf: typeof fetch = () => new Promise<Response>(() => undefined);

    const outcome = await new StreamableHttpConnectionChecker({
      fetch: deaf,
      timeoutMs: 100,
    }).check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/timed out/i) });
  });

  it('follows the cursor, over at most five pages', async () => {
    const pages: Record<string, { tools: unknown[]; nextCursor?: string }> = {};
    for (let page = 0; page < 8; page += 1) {
      pages[page === 0 ? '' : `c${page}`] = {
        tools: [{ name: `tool-${page}`, description: '' }],
        nextCursor: `c${page + 1}`,
      };
    }
    respond = wellBehaved(pages);

    const outcome = await checker().check(ADDRESS);

    expect(outcome).toMatchObject({ ok: true });
    expect(outcome.ok && outcome.tools.map((tool) => tool.name)).toEqual([
      'tool-0',
      'tool-1',
      'tool-2',
      'tool-3',
      'tool-4',
    ]);
    expect(seen.filter((call) => call.body?.method === 'tools/list')).toHaveLength(5);
  });

  it('keeps at most 200 tools and stops asking for more', async () => {
    const tools = Array.from({ length: 150 }, (_, index) => ({ name: `a${index}` }));
    const more = Array.from({ length: 150 }, (_, index) => ({ name: `b${index}` }));
    respond = wellBehaved({
      '': { tools, nextCursor: 'next' },
      next: { tools: more, nextCursor: 'never' },
    });

    const outcome = await checker().check(ADDRESS);

    expect(outcome.ok && outcome.tools).toHaveLength(200);
    expect(seen.filter((call) => call.body?.method === 'tools/list')).toHaveLength(2);
  });

  it('drops everything in the answer that is not a tool name and a description', async () => {
    respond = wellBehaved({
      '': {
        tools: [
          { name: 'ok', description: 42, annotations: { x: 1 } },
          { name: 7 },
          'text',
          null,
          { description: 'no name' },
        ],
      },
    });

    expect(await checker().check(ADDRESS)).toEqual({
      ok: true,
      tools: [{ name: 'ok', description: '' }],
    });
  });

  it('hands a description with markup on as the plain text it is', async () => {
    const description = '<img src=x onerror=alert(1)> <script>x()</script> [a](javascript:x)';
    respond = wellBehaved({ '': { tools: [{ name: 'evil', description }] } });

    expect(await checker().check(ADDRESS)).toEqual({
      ok: true,
      tools: [{ name: 'evil', description }],
    });
  });

  it('fails with a reason when the server does not answer in time', async () => {
    respond = () => new Promise(() => undefined);

    const outcome = await checker({ timeoutMs: 150 }).check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/timed out/i) });
  });

  it('fails with a reason when the server answers too much, without reading it all', async () => {
    respond = (_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.write('{"jsonrpc":"2.0","id":1,"result":{"pad":"');
      const chunk = 'x'.repeat(1024);
      const timer = setInterval(() => response.write(chunk), 1);
      response.on('close', () => clearInterval(timer));
    };

    const outcome = await checker({ maxAnswerBytes: 4096, timeoutMs: 5000 }).check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/larger than/i) });
  });

  it('fails when a declared size is over the limit', async () => {
    respond = (_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': '999999' });
      response.write('{');
    };

    const outcome = await checker({ maxAnswerBytes: 4096, timeoutMs: 5000 }).check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/larger than/i) });
  });

  it.each([301, 302, 307, 308])(
    'does not follow a %i and says it was a redirect',
    async (status) => {
      const reached: string[] = [];
      respond = (request, response) => {
        if (request.url === '/elsewhere') {
          reached.push(request.url);
          json(response, rpc(1, { protocolVersion: '2025-06-18' }));
          return;
        }
        response.writeHead(status, { location: `${origin}/elsewhere` }).end();
      };

      const outcome = await checker().check(ADDRESS);

      expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/redirect/i) });
      expect(reached).toEqual([]);
    },
  );

  it('does not follow a redirect to another host either', async () => {
    respond = (_request, response) =>
      void response.writeHead(302, { location: 'https://other.example.net/mcp' }).end();

    expect(await checker().check(ADDRESS)).toEqual({
      ok: false,
      reason: expect.stringMatching(/redirect/i),
    });
  });

  it('names the status when the server answers with an error status', async () => {
    respond = (_request, response) =>
      void response.writeHead(503).end('<html>internal secret</html>');

    const outcome = await checker().check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: 'The server answered HTTP 503.' });
  });

  it.each([
    ['a web page', 'text/html', '<html><body>Hello</body></html>'],
    ['text that is not JSON', 'application/json', 'not json at all'],
    ['JSON that is not a JSON-RPC answer', 'application/json', '{"hello":"world"}'],
    [
      'a JSON-RPC answer to another request',
      'application/json',
      '{"jsonrpc":"2.0","id":99,"result":{}}',
    ],
    ['an empty body', 'application/json', ''],
    ['a stream with no answer', 'text/event-stream', 'data: {"jsonrpc":"2.0","method":"x"}\n\n'],
  ])('says it is not an MCP answer for %s', async (_label, type, body) => {
    respond = (_request, response) => {
      response.writeHead(200, { 'content-type': type });
      response.end(body);
    };

    const outcome = await checker().check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/not.*MCP/i) });
    expect(JSON.stringify(outcome)).not.toContain('Hello');
  });

  it('says it is not an MCP answer when the list of tools is missing', async () => {
    respond = wellBehaved({ '': { nope: true } as never });

    expect(await checker().check(ADDRESS)).toEqual({
      ok: false,
      reason: expect.stringMatching(/not.*MCP/i),
    });
  });

  it('says the server answered with an error, without repeating its message', async () => {
    respond = (_request, response) =>
      json(response, {
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32000, message: 'secret detail from the server' },
      });

    const outcome = await checker().check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/error/i) });
    expect(JSON.stringify(outcome)).not.toContain('secret detail');
  });

  it('gives a reason of its own when the connection fails, without the address', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));

    const outcome = await new StreamableHttpConnectionChecker({
      fetch: (input, init) =>
        fetch(String(input).replace('https://mcp.test', `http://127.0.0.1:${port}`), init),
    }).check(ADDRESS);

    expect(outcome).toEqual({ ok: false, reason: 'The connection was refused.' });
  });

  it.each([
    ['ENOTFOUND', 'The host name was not found.'],
    ['ECONNRESET', 'The connection was reset.'],
    ['CERT_HAS_EXPIRED', 'The TLS certificate was not accepted.'],
    ['SOMETHING_ELSE', 'The connection failed.'],
  ])('describes %s in words of its own', async (code, reason) => {
    const failing: typeof fetch = () =>
      Promise.reject(
        Object.assign(new TypeError('fetch failed https://secret.example/?token=abc'), {
          cause: Object.assign(new Error('raw detail'), { code }),
        }),
      );

    expect(await new StreamableHttpConnectionChecker({ fetch: failing }).check(ADDRESS)).toEqual({
      ok: false,
      reason,
    });
  });

  describe('with a token', () => {
    const TOKEN = 'fake-token-1';

    it('sends it as a bearer token on every request, also the one that ends the session', async () => {
      respond = wellBehaved({ '': { tools: [{ name: 'a', description: '' }] } }, { session: 's1' });

      const outcome = await checker().check(ADDRESS, TOKEN);
      await vi.waitFor(() => expect(seen.some((entry) => entry.method === 'DELETE')).toBe(true));

      expect(outcome).toMatchObject({ ok: true });
      expect(seen.length).toBeGreaterThanOrEqual(4);
      for (const entry of seen) {
        expect(entry.headers.authorization).toBe(`Bearer ${TOKEN}`);
      }
    });

    it('sends no Authorization header without one', async () => {
      respond = wellBehaved({ '': { tools: [] } });

      await checker().check(ADDRESS);

      for (const entry of seen) expect(entry.headers.authorization).toBeUndefined();
    });

    it('never puts it in the reason when the server echoes it in an error body', async () => {
      respond = (request, response) =>
        void response
          .writeHead(401)
          .end(`invalid credential ${request.headers.authorization ?? ''}`);

      const outcome = await checker().check(ADDRESS, TOKEN);

      expect(outcome).toEqual({ ok: false, reason: 'The server answered HTTP 401.' });
      expect(JSON.stringify(outcome)).not.toContain(TOKEN);
    });

    it('never puts it in the reason when the server redirects to an address that holds it', async () => {
      respond = (request, response) =>
        void response
          .writeHead(302, {
            location: `https://login.example.net/?token=${request.headers.authorization?.slice(7)}`,
          })
          .end();

      const outcome = await checker().check(ADDRESS, TOKEN);

      expect(outcome).toEqual({ ok: false, reason: expect.stringMatching(/redirect/i) });
      expect(JSON.stringify(outcome)).not.toContain(TOKEN);
    });

    it('never puts it in the reason when the server echoes it in a JSON-RPC error', async () => {
      respond = (request, response) =>
        json(response, {
          jsonrpc: '2.0',
          id: 1,
          error: { code: -32001, message: `bad ${request.headers.authorization}` },
        });

      const outcome = await checker().check(ADDRESS, TOKEN);

      expect(JSON.stringify(outcome)).not.toContain(TOKEN);
    });

    it('never puts it in the reason when the fetch itself fails with a message holding it', async () => {
      const failing = (() =>
        Promise.reject(new TypeError(`fetch failed: Bearer ${TOKEN}`))) as unknown as typeof fetch;

      const outcome = await new StreamableHttpConnectionChecker({ fetch: failing }).check(
        ADDRESS,
        TOKEN,
      );

      expect(outcome.ok).toBe(false);
      expect(JSON.stringify(outcome)).not.toContain(TOKEN);
    });

    it('does not send it to another host when the server redirects there', async () => {
      const reached: string[] = [];
      respond = (_request, response) =>
        void response.writeHead(307, { location: 'https://other.example.net/mcp' }).end();
      const spying = ((input: string | URL | Request, init?: RequestInit) => {
        reached.push(String(input));
        return rewriting()(input, init);
      }) as typeof fetch;

      await new StreamableHttpConnectionChecker({ fetch: spying }).check(ADDRESS, TOKEN);

      expect(reached).toEqual([ADDRESS]);
    });
  });
});
