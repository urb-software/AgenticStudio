import { vi } from 'vitest';
import type {
  McpConnectionCheckOutput,
  McpServerOutput,
  ProblemDetails,
} from '../../../platform/api';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

interface ScriptedResponse {
  status: number;
  body: unknown;
}

export const SERVER_ID = '00000000-0000-4000-8000-000000000001';
export const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

export function server(
  name: string,
  overrides: Partial<McpServerOutput> = {},
  index = 1,
): McpServerOutput {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    name,
    url: `https://${name}.example.com/mcp`,
    lastCheck: null,
    hasToken: false,
    ...overrides,
  };
}

export function passedCheck(
  tools: McpConnectionCheckOutput['tools'],
  at = new Date().toISOString(),
): McpConnectionCheckOutput {
  return { at, ok: true, tools };
}

export function failedCheck(
  reason: string,
  at = new Date().toISOString(),
): McpConnectionCheckOutput {
  return { at, ok: false, reason, tools: [] };
}

export function problem(
  status: number,
  title: string,
  errors?: ProblemDetails['errors'],
): ProblemDetails {
  return {
    type: 'about:blank',
    title,
    status,
    detail: `${title} (test)`,
    correlationId: '00000000-0000-4000-8000-000000000000',
    ...(errors ? { errors } : {}),
  };
}

function json(status: number, body: unknown): Response {
  if (status === 204) return new Response(null, { status });
  const contentType = status >= 400 ? 'application/problem+json' : 'application/json';
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': contentType } });
}

/**
 * A fake `/api/mcp/servers` behind `fetch`, so the real client and TanStack Query run. It keeps
 * the contract, not the API's rules; tests script error responses and the answer of a check.
 */
export function fakeMcpApi(initial: McpServerOutput[] = [], switchedOn: string[] = []) {
  const servers = [...initial];
  /** The ids switched on for each project; a project the fake has not heard of has none. */
  const bound = new Map<string, string[]>([[PROJECT_ID, [...switchedOn]]]);
  const scripted: Record<Method, ScriptedResponse[]> = {
    GET: [],
    POST: [],
    PATCH: [],
    PUT: [],
    DELETE: [],
  };
  const calls: { method: Method; path: string; body: unknown }[] = [];
  let nextId = initial.length + 1;
  let checkAnswer: () => Promise<McpConnectionCheckOutput> = () => Promise.resolve(passedCheck([]));

  const fetch = vi.fn(async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    const method = request.method as Method;
    const text =
      method === 'POST' || method === 'PATCH' || method === 'PUT' ? await request.text() : '';
    const body: unknown = text === '' ? undefined : JSON.parse(text);
    calls.push({ method, path: pathname, body });
    const scriptedResponse = scripted[method].shift();
    if (scriptedResponse) return json(scriptedResponse.status, scriptedResponse.body);
    const projectMatch = /^\/api\/projects\/([^/]+)\/mcp-servers$/.exec(pathname);
    if (projectMatch) {
      const projectId = projectMatch[1]!;
      if (method === 'PUT') {
        bound.set(projectId, [...(body as { serverIds: string[] }).serverIds]);
      }
      // A server removed since is no longer switched on, as in the database.
      const known = (bound.get(projectId) ?? []).filter((id) =>
        servers.some((candidate) => candidate.id === id),
      );
      return json(200, { serverIds: known });
    }
    const match = /^\/api\/mcp\/servers(?:\/([^/]+)(\/check)?)?$/.exec(pathname);
    if (!match) return json(404, problem(404, 'Not Found'));
    const id = match[1];
    const current = servers.find((candidate) => candidate.id === id);
    if (!id) {
      if (method === 'GET') {
        return json(200, {
          items: [...servers].sort((a, b) => a.name.localeCompare(b.name)),
        });
      }
      const input = body as { name: string; url: string; token?: string };
      const created = server(
        input.name,
        { url: input.url, hasToken: input.token !== undefined },
        nextId++,
      );
      servers.push(created);
      return json(201, created);
    }
    if (!current) return json(404, problem(404, 'Server not found'));
    if (match[2]) {
      const check = await checkAnswer();
      current.lastCheck = check;
      return json(200, check);
    }
    if (method === 'DELETE') {
      servers.splice(servers.indexOf(current), 1);
      return json(204, null);
    }
    const input = body as { name?: string; url?: string; token?: string | null };
    if (input.token !== undefined) {
      current.hasToken = input.token !== null;
      current.lastCheck = null;
    }
    if (input.name !== undefined) current.name = input.name;
    if (input.url !== undefined && input.url !== current.url) {
      current.url = input.url;
      current.lastCheck = null;
    }
    return json(200, current);
  });
  vi.stubGlobal('fetch', fetch);

  return {
    /** Requests by method, in order. */
    calls: (method: Method) => calls.filter((call) => call.method === method),
    /** The next request with `method` gets this response instead of the default. */
    respondNext(method: Method, status: number, body: unknown) {
      scripted[method].push({ status, body });
    },
    /** What the next checks answer; a promise that stays pending shows the waiting state. */
    answerChecks(answer: () => Promise<McpConnectionCheckOutput>) {
      checkAnswer = answer;
    },
    /** The ids switched on for the project as the fake holds them now. */
    switchedOn: (projectId = PROJECT_ID) => [...(bound.get(projectId) ?? [])],
    /** The server as the fake holds it now. */
    stored: (id: string) => servers.find((candidate) => candidate.id === id),
  };
}
