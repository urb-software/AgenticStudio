import type { AuditOrigin } from '../audit/api-token-audit.js';
import { lifecycleEntry } from '../audit/audit-row.js';
import { InMemoryAuditStore } from './in-memory-audit-store.js';
import { isActive } from '../api-token-status.js';
import type { ApiTokenProjectLookup } from '../api-token-project-lookup.js';
import type {
  ApiTokenStore,
  CreateOutcome,
  NewApiToken,
  StoredApiToken,
} from '../api-token-store.js';

const ORIGIN: AuditOrigin = { ip: '127.0.0.1', correlationId: 'test-correlation', route: 'TEST /' };

/** A fake of the store port; "active" is the shared {@link isActive} rule. */
export class InMemoryApiTokenStore implements ApiTokenStore {
  readonly rows: StoredApiToken[] = [];
  private next = 0;

  constructor(readonly audit = new InMemoryAuditStore()) {}

  async createIfAllowed(
    token: NewApiToken,
    now: Date,
    maxActive: number,
    origin: AuditOrigin = ORIGIN,
  ): Promise<CreateOutcome> {
    const active = this.rows.filter((row) => isActive(row, now));
    if (active.length >= maxActive) return { status: 'limit_reached' };
    if (active.some((row) => row.name.toLowerCase() === token.name.toLowerCase())) {
      return { status: 'name_taken' };
    }
    this.next += 1;
    const stored: StoredApiToken = {
      ...token,
      id: `00000000-0000-4000-8000-${String(this.next).padStart(12, '0')}`,
      createdAt: new Date(now.getTime() + this.next),
      revokedAt: null,
      lastUsedAt: null,
    };
    this.rows.push(stored);
    await this.audit.append(lifecycleEntry('token.created', stored.id, origin, now));
    return { status: 'created', token: stored };
  }

  async findById(id: string): Promise<StoredApiToken | null> {
    return this.rows.find((row) => row.id === id) ?? null;
  }

  async list(): Promise<StoredApiToken[]> {
    return [...this.rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async findByHash(tokenHash: string): Promise<StoredApiToken | null> {
    return this.rows.find((row) => row.tokenHash === tokenHash) ?? null;
  }

  async touchLastUsed(id: string, now: Date, minIntervalMs: number): Promise<void> {
    const row = this.rows.find((candidate) => candidate.id === id);
    if (
      row &&
      (row.lastUsedAt === null || row.lastUsedAt.getTime() <= now.getTime() - minIntervalMs)
    ) {
      row.lastUsedAt = now;
    }
  }

  async revoke(
    id: string,
    now: Date,
    origin: AuditOrigin = ORIGIN,
  ): Promise<StoredApiToken | undefined> {
    const row = this.rows.find((candidate) => candidate.id === id);
    if (row && isActive(row, now)) {
      row.revokedAt = now;
      await this.audit.append(lifecycleEntry('token.revoked', id, origin, now));
    }
    return row;
  }

  async revokeAllActive(now: Date, origin: AuditOrigin = ORIGIN): Promise<number> {
    const active = this.rows.filter((row) => isActive(row, now));
    for (const row of active) {
      row.revokedAt = now;
      await this.audit.append(lifecycleEntry('token.revoke_all', row.id, origin, now));
    }
    return active.length;
  }
}

/** The Projects that exist, by id. */
export class FixedProjects implements ApiTokenProjectLookup {
  constructor(private readonly names: Record<string, string>) {}

  async projectNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return new Map(ids.flatMap((id) => (this.names[id] ? [[id, this.names[id]] as const] : [])));
  }
}
