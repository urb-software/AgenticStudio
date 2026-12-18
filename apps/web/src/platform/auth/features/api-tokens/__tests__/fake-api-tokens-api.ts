import { vi } from 'vitest';
import type { ApiTokenOutput, CreatedApiTokenOutput, ProblemDetails } from '../../../../api';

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

function json(status: number, body: unknown): Response {
  const contentType = status >= 400 ? 'application/problem+json' : 'application/json';
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': contentType } });
}

/** A fake `/api/api-tokens` and `/api/projects` behind `fetch`, so the real client runs. */
export function fakeApiTokensApi(initial: ApiTokenOutput[] = [], accessEnabled = true) {
  const tokens = [...initial];
  const created: { name: string; projects: unknown; expiresAt: string }[] = [];
  let refusal: { status: number; body: ProblemDetails } | undefined;
  let listFails = false;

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
  };
}
