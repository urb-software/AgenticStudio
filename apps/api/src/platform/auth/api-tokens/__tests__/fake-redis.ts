import type { Redis } from 'ioredis';

/**
 * Stands in for the counter script of the API token rate limiter: INCR, a TTL set by the first
 * hit, and the TTL left, on a clock the test moves. It models the script, not Redis in general.
 */
export class FakeRedis {
  now = 0;
  down = false;
  readonly evals: unknown[][] = [];
  private readonly counters = new Map<string, { count: number; expiresAt: number }>();

  async eval(_script: string, _numKeys: number, ...args: unknown[]): Promise<[number, number]> {
    if (this.down) throw new Error('connection refused');
    this.evals.push(args);
    const key = String(args[0]);
    const windowMs = Number(args[1]);
    let entry = this.counters.get(key);
    if (entry === undefined || entry.expiresAt <= this.now) {
      entry = { count: 0, expiresAt: this.now + windowMs };
      this.counters.set(key, entry);
    }
    entry.count += 1;
    return [entry.count, entry.expiresAt - this.now];
  }

  keys(): string[] {
    return [...this.counters.keys()];
  }

  asRedis(): Redis {
    return this as unknown as Redis;
  }
}
