import { vi } from 'vitest';
import type {
  ApiTokenHistoryItemOutput,
  ApiTokenOutput,
  CreatedApiTokenOutput,
  ProblemDetails,
} from '../../../../api';

export const PROJECT_A = '11111111-1111-4111-8111-111111111111';
export const PROJECT_B = '22222222-2222-4222-8222-222222222222';
export const TOKEN_VALUE = 'sat_TestOnlyValue0123456789abcdefghijklmnopqrs';

const DAY = 86_400_000;

export function token(name: string, overrides: Partial<ApiTokenOutput> = {}): ApiTokenOutput {
  return {
    id: `00000000-0000-4000-8000-${String(name.length).padStart(12, '0')}`,
    name,
    prefix: 'sat_AbCd',
    scope: 'read',
    reach: { kind: 'all' },
    createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    expiresAt: new Date(Date.now() + 5 * DAY).toISOString(),
    lastUsedAt: null,
    revokedAt: null,
    status: 'active',
    ...overrides,
  };
}

export function problem(
  status: number,
  detail: string,
  errors?: ProblemDetails['errors'],
): ProblemDetails {
  return {
    type: 'about:blank',
    title: status === 409 ? 'Conflict' : 'Bad Request',
    status,
    detail,
    correlationId: '00000000-0000-4000-8000-000000000000',
    ...(errors ? { errors } : {}),
  };
}

export function historyItem(
  overrides: Partial<ApiTokenHistoryItemOutput> = {},
): ApiTokenHistoryItemOutput {
  return {
    id: crypto.randomUUID(),
    occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
    actor: 'operator',
    action: 'request.denied',
    result: 'denied',
    reason: 'revoked',
    project: null,
    ip: '203.0.113.7',
    route: 'GET /api/projects',
    correlationId: 'c',
    ...overrides,
  };
}

function json(status: number, body: unknown): Response {
  const contentType = status >= 400 ? 'application/problem+json' : 'application/json';
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': contentType } });
}

/** A fake `/api/api-tokens` and `/api/projects` behind `fetch`, so the real client runs. */
export function fakeApiTokensApi(
  initial: ApiTokenOutput[] = [],
  accessEnabled = true,
  history: Record<string, ApiTokenHistoryItemOutput[]> = {},
  pageSize = 50,
) {
  const tokens = [...initial];
  const created: { name: string; projects: unknown; expiresAt: string }[] = [];
  let refusal: { status: number; body: ProblemDetails } | undefined;
  let listFails = false;
  let revokeFails = false;
  let revokeAllCalls = 0;
  const revoked: string[] = [];
  const historyReads: { id: string; before: string | null }[] = [];
  let historyFails = false;
  const revoke = (item: ApiTokenOutput) => {
    item.status = 'revoked';
    item.revokedAt = new Date().toISOString();
  };

  const fetch = vi.fn(async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/projects') {
      return json(200, {
        items: [
          { id: PROJECT_A, name: 'Alpha', createdAt: new Date().toISOString() },
          { id: PROJECT_B, name: 'Beta', createdAt: new Date().toISOString() },
        ],
      });
    }
    const historyOf = /^\/api\/api-tokens\/([^/]+)\/history$/.exec(pathname);
    if (historyOf && request.method === 'GET') {
      const before = new URL(request.url).searchParams.get('before');
      historyReads.push({ id: historyOf[1]!, before });
      if (historyFails) return json(500, problem(500, 'boom'));
      const all = history[historyOf[1]!] ?? [];
      const start = before === null ? 0 : Number(before);
      const end = start + pageSize;
      return json(200, {
        items: all.slice(start, end),
        nextCursor: end < all.length ? String(end) : null,
      });
    }
    if (pathname === '/api/api-tokens/revoke-all' && request.method === 'POST') {
      revokeAllCalls += 1;
      const active = tokens.filter((item) => item.status === 'active');
      active.forEach((item) => revoke(item));
      return json(200, { revoked: active.length });
    }
    const revokeOne = /^\/api\/api-tokens\/([^/]+)\/revoke$/.exec(pathname);
    if (revokeOne && request.method === 'POST') {
      revoked.push(revokeOne[1]!);
      const found = tokens.find((item) => item.id === revokeOne[1]);
      if (!found) return json(404, problem(404, 'No API token has this id.'));
      if (revokeFails) return json(500, problem(500, 'boom'));
      if (found.status === 'active') revoke(found);
      return json(200, found);
    }
    if (pathname !== '/api/api-tokens') return json(404, problem(404, 'Not found'));
    if (request.method === 'GET') {
      return listFails
        ? json(500, problem(500, 'boom'))
        : json(200, { items: [...tokens], accessEnabled });
    }
    const body = (await request.json()) as { name: string; projects: unknown; expiresAt: string };
    created.push(body);
    if (refusal) return json(refusal.status, refusal.body);
    const view = token(body.name, {
      reach:
        body.projects === 'all'
          ? { kind: 'all' }
          : {
              kind: 'listed',
              projects: (body.projects as string[]).map((id) => ({
                id,
                name: id === PROJECT_A ? 'Alpha' : 'Beta',
              })),
            },
      expiresAt: body.expiresAt,
    });
    tokens.unshift(view);
    const answer: CreatedApiTokenOutput = { ...view, value: TOKEN_VALUE };
    return json(201, answer);
  });
  vi.stubGlobal('fetch', fetch);

  return {
    /** The create requests the form sent, in order. */
    created: () => [...created],
    refuseNextCreate(status: number, body: ProblemDetails) {
      refusal = { status, body };
    },
    failList() {
      listFails = true;
    },
    failRevoke() {
      revokeFails = true;
    },
    /** The ids the screen asked to revoke, in order. */
    revoked: () => [...revoked],
    revokeAllCalls: () => revokeAllCalls,
    /** The history reads: the token and the page marker, in order. */
    historyReads: () => [...historyReads],
    failHistory() {
      historyFails = true;
    },
  };
}
