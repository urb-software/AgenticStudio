import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { clientIpLimitKey } from '../../client-ip-limit-key.js';
import { REDIS_CLIENT } from '../../redis.js';
import { API_TOKEN_CLOCK, type Clock } from '../api-token-clock.js';
import { FIXED_WINDOW_HIT } from '../api-token-rate-limiter.js';
import {
  API_TOKEN_AUDIT_STORE,
  type ApiTokenAuditStore,
  type AuditOrigin,
  DENIED_AUDIT_RATE,
  type DenialReason,
  OPERATOR_ACTOR,
} from './api-token-audit.js';

export interface Denial {
  /** Null for an unknown token. */
  tokenId: string | null;
  reason: DenialReason;
  projectId?: string | null;
}

/** A denial, or the work of finding it out, which only runs once the address has room. */
export type DenialSource = Denial | (() => Promise<Denial>);

type CapState = 'room' | 'full' | 'unreadable';

/**
 * Records denied API token requests. It never throws, so a failed write cannot change the status
 * the caller answers, and it logs only an error's class, never its message (which may echo a
 * hash). A flood from one address keeps at most {@link DENIED_AUDIT_RATE} rows a minute.
 */
@Injectable()
export class ApiTokenDenials {
  private readonly logger = new Logger('ApiTokenAudit');

  constructor(
    @Inject(API_TOKEN_AUDIT_STORE) private readonly store: ApiTokenAuditStore,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(API_TOKEN_CLOCK) private readonly clock: Clock,
  ) {}

  async record(source: DenialSource, origin: AuditOrigin): Promise<void> {
    try {
      const cap = await this.capState(origin.ip);
      if (cap === 'full') return;
      const denial = typeof source === 'function' ? await source() : source;
      if (cap === 'unreadable' && denial.tokenId === null) {
        this.logger.warn(
          'The denied-request audit counter is unavailable; an unknown-token row was dropped [count=1]',
        );
        return;
      }
      await this.store.append({
        ...origin,
        occurredAt: this.clock(),
        actor: OPERATOR_ACTOR,
        tokenId: denial.tokenId,
        action: 'request.denied',
        projectId: denial.projectId ?? null,
        result: 'denied',
        reason: denial.reason,
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : 'unknown error';
      this.logger.error(`Could not record a denied API token request [${name}]`);
    }
  }

  private async capState(ip: string): Promise<CapState> {
    const { maxRows, windowMs } = DENIED_AUDIT_RATE;
    let count: number;
    try {
      const reply = await this.redis.eval(
        FIXED_WINDOW_HIT,
        1,
        `studio:api-token-audit:denied:${clientIpLimitKey(ip)}`,
        windowMs,
      );
      count = Number((reply as [number, number])[0]);
    } catch {
      return 'unreadable';
    }
    if (count === maxRows + 1) {
      this.logger.warn(
        `Denied-request audit cap reached; later denials this minute are not stored [count=${count}]`,
      );
    }
    return count <= maxRows ? 'room' : 'full';
  }
}
