import { isActive } from '../api-token-status.js';
import type { ApiTokenProjectLookup } from '../api-token-project-lookup.js';
import type {
  ApiTokenStore,
  CreateOutcome,
  NewApiToken,
  StoredApiToken,
} from '../api-token-store.js';

/** A fake of the store port; "active" is the shared {@link isActive} rule. */
export class InMemoryApiTokenStore implements ApiTokenStore {
  readonly rows: StoredApiToken[] = [];
  private next = 0;

  async createIfAllowed(token: NewApiToken, now: Date, maxActive: number): Promise<CreateOutcome> {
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
    return { status: 'created', token: stored };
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

  async revoke(id: string, now: Date): Promise<StoredApiToken | undefined> {
    const row = this.rows.find((candidate) => candidate.id === id);
    if (row && isActive(row, now)) row.revokedAt = now;
    return row;
  }

  async revokeAllActive(now: Date): Promise<number> {
    const active = this.rows.filter((row) => isActive(row, now));
    for (const row of active) row.revokedAt = now;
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
