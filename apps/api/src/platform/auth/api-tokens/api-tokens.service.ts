import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type FieldError,
  FieldProblemException,
  ProblemException,
} from '../../http/problem-details.js';
import { API_TOKEN_CLOCK, type Clock } from './api-token-clock.js';
import { checkExpiry } from './api-token-expiry.js';
import {
  API_TOKEN_NAME_MAX,
  MAX_ACTIVE_TOKENS,
  NAME_REQUIRED,
  NAME_TAKEN,
  NAME_TOO_LONG,
  PROJECT_MISSING,
  PROJECTS_REQUIRED,
} from './api-token-limits.js';
import {
  API_TOKEN_PROJECT_LOOKUP,
  type ApiTokenProjectLookup,
} from './api-token-project-lookup.js';
import {
  API_TOKEN_STORE,
  type ApiTokenScope,
  type ApiTokenStore,
  type StoredApiToken,
} from './api-token-store.js';
import { type ApiTokenStatus, statusOf } from './api-token-status.js';
import { generateApiTokenValue, hashApiTokenValue, prefixOf } from './api-token-value.js';

export type ApiTokenReach =
  { kind: 'all' } | { kind: 'listed'; projects: { id: string; name: string }[] };

export interface ApiTokenView {
  id: string;
  name: string;
  prefix: string;
  scope: ApiTokenScope;
  reach: ApiTokenReach;
  createdAt: Date;
  expiresAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  status: ApiTokenStatus;
}

export interface CreateApiToken {
  name: string;
  projects: 'all' | string[];
  expiresAt: Date;
}

/** The problem `type` of the limit refusal. */
export const API_TOKEN_LIMIT_PROBLEM = 'urn:agentic-studio:problem:api-token-limit';

/** Creating, listing and revoking API tokens, in the operator's session only. */
@Injectable()
export class ApiTokensService {
  constructor(
    @Inject(API_TOKEN_STORE) private readonly store: ApiTokenStore,
    @Inject(API_TOKEN_PROJECT_LOOKUP) private readonly projects: ApiTokenProjectLookup,
    @Inject(API_TOKEN_CLOCK) private readonly clock: Clock,
  ) {}

  /** Creates the token. The value is in the answer and nowhere else, and is never stored. */
  async create(input: CreateApiToken): Promise<{ value: string; token: ApiTokenView }> {
    const now = this.clock();
    const name = input.name.trim();
    const projectIds = input.projects === 'all' ? [] : [...new Set(input.projects)];
    const errors: FieldError[] = [];
    if (name === '') errors.push({ path: 'name', message: NAME_REQUIRED });
    if (name.length > API_TOKEN_NAME_MAX) {
      errors.push({ path: 'name', message: NAME_TOO_LONG });
    }
    const expiry = checkExpiry(input.expiresAt, now);
    if (!expiry.ok) errors.push({ path: 'expiresAt', message: expiry.message });
    let names: ReadonlyMap<string, string> = new Map();
    if (input.projects !== 'all') {
      if (projectIds.length === 0) {
        errors.push({ path: 'projects', message: PROJECTS_REQUIRED });
      } else {
        names = await this.projects.projectNames(projectIds);
        if (projectIds.some((id) => !names.has(id))) {
          errors.push({ path: 'projects', message: PROJECT_MISSING });
        }
      }
    }
    if (errors.length > 0) {
      throw new FieldProblemException(HttpStatus.BAD_REQUEST, 'The request is invalid.', errors);
    }

    const value = generateApiTokenValue();
    const outcome = await this.store.createIfAllowed(
      {
        name,
        prefix: prefixOf(value),
        tokenHash: hashApiTokenValue(value),
        scope: 'read',
        allProjects: input.projects === 'all',
        projectIds,
        expiresAt: input.expiresAt,
      },
      now,
      MAX_ACTIVE_TOKENS,
    );
    if (outcome.status === 'name_taken') {
      const message = NAME_TAKEN;
      throw new FieldProblemException(HttpStatus.CONFLICT, message, [{ path: 'name', message }]);
    }
    if (outcome.status === 'limit_reached') {
      throw new ProblemException(HttpStatus.CONFLICT, {
        type: API_TOKEN_LIMIT_PROBLEM,
        title: 'Too many tokens',
        detail: `At most ${MAX_ACTIVE_TOKENS} tokens can be active. Wait for one to expire, or revoke one.`,
      });
    }
    return { value, token: view(outcome.token, names, now) };
  }

  async list(): Promise<ApiTokenView[]> {
    const now = this.clock();
    const tokens = await this.store.list();
    const names = await this.projects.projectNames([
      ...new Set(tokens.flatMap((t) => t.projectIds)),
    ]);
    return tokens.map((token) => view(token, names, now));
  }

  /** Revokes the token if it is active; a revoked or expired one is returned as it is. */
  async revoke(id: string): Promise<ApiTokenView> {
    const now = this.clock();
    const token = UUID.test(id) ? await this.store.revoke(id, now) : undefined;
    if (token === undefined) {
      throw new ProblemException(HttpStatus.NOT_FOUND, {
        type: 'about:blank',
        title: 'Token not found',
        detail: 'No API token has this id.',
      });
    }
    const names = await this.projects.projectNames(token.projectIds);
    return view(token, names, now);
  }

  /** Revokes every active token at one time. Expired tokens stay expired. */
  async revokeAll(): Promise<{ revoked: number }> {
    return { revoked: await this.store.revokeAllActive(this.clock()) };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function view(token: StoredApiToken, names: ReadonlyMap<string, string>, now: Date): ApiTokenView {
  return {
    id: token.id,
    name: token.name,
    prefix: token.prefix,
    scope: token.scope,
    reach: token.allProjects
      ? { kind: 'all' }
      : {
          kind: 'listed',
          projects: token.projectIds.flatMap((id) => {
            const name = names.get(id);
            return name === undefined ? [] : [{ id, name }];
          }),
        },
    createdAt: token.createdAt,
    expiresAt: token.expiresAt,
    lastUsedAt: token.lastUsedAt,
    revokedAt: token.revokedAt,
    status: statusOf(token, now),
  };
}
