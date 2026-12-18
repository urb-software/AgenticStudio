import type {
  ApiTokenAuditStore,
  AuditCursor,
  AuditEntry,
  StoredAuditEntry,
} from '../audit/api-token-audit.js';

/** A fake of the audit store port. `failing` makes every append throw, like a lost database. */
export class InMemoryAuditStore implements ApiTokenAuditStore {
  readonly rows: StoredAuditEntry[] = [];
  failing = false;
  private next = 0;

  async append(entry: AuditEntry): Promise<void> {
    if (this.failing) throw new Error('audit store down');
    this.next += 1;
    this.rows.push({
      ...entry,
      id: `00000000-0000-4000-8000-${String(this.next).padStart(12, '0')}`,
    });
  }

  async history(tokenId: string, limit: number, after?: AuditCursor): Promise<StoredAuditEntry[]> {
    return this.rows
      .filter((row) => row.tokenId === tokenId)
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || (a.id < b.id ? 1 : -1))
      .filter(
        (row) =>
          after === undefined ||
          row.occurredAt.getTime() < after.occurredAt.getTime() ||
          (row.occurredAt.getTime() === after.occurredAt.getTime() && row.id < after.id),
      )
      .slice(0, limit);
  }

  async deleteOlderThan(cutoff: Date, limit: number): Promise<number> {
    const doomed = this.rows.filter((row) => row.occurredAt < cutoff).slice(0, limit);
    for (const row of doomed) this.rows.splice(this.rows.indexOf(row), 1);
    return doomed.length;
  }
}
