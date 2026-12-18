import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { clientIpLimitKey } from '../../client-ip-limit-key.js';
import { REDIS_CLIENT } from '../../redis.js';
import { redactSecrets } from '../../../http/redact.js';
import { API_TOKEN_CLOCK, type Clock } from '../api-token-clock.js';
import { FIXED_WINDOW_HIT } from '../api-token-rate-limiter.js';
import {
  API_TOKEN_AUDIT_STORE,
  type ApiTokenAuditStore,
  type AuditOrigin,
  DENIED_AUDIT_RATE,
  type DenialReason,
} from './api-token-audit.js';

export interface Denial {
  /** Null for an unknown token. */
  tokenId: string | null;
  reason: DenialReason;
  projectId?: string | null;
}

/**
 * Records denied API token requests. It never throws, so a failed write cannot change the status
 * the caller answers. A flood from one address (an unknown token tried over and over) keeps at
 * most {@link DENIED_AUDIT_RATE} rows a minute; the rest only raise a count in the log.
 */
@Injectable()
export class ApiTokenDenials {
  private readonly logger = new Logger('ApiTokenAudit');

  constructor(
    @Inject(API_TOKEN_AUDIT_STORE) private readonly store: ApiTokenAuditStore,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(API_TOKEN_CLOCK) private readonly clock: Clock,
  ) {}

  async record(denial: Denial, origin: AuditOrigin): Promise<void> {
    try {
      if (!(await this.withinCap(origin.ip))) return;
      await this.store.append({
        ...origin,
        occurredAt: this.clock(),
        actor: 'operator',
        tokenId: denial.tokenId,
        action: 'request.denied',
        projectId: denial.projectId ?? null,
        result: 'denied',
        reason: denial.reason,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Could not record a denied API token request [reason=${denial.reason}]`,
        redactSecrets(message),
      );
    }
  }

  /** Whether this address may still add a row this minute. An unreadable counter lets it. */
  private async withinCap(ip: string): Promise<boolean> {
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
      this.logger.warn('The denied-request audit counter is unavailable; the row is kept.');
      return true;
    }
    if (count === maxRows + 1) {
      this.logger.warn(
        `Denied-request audit cap reached; later denials this minute are not stored [count=${count}]`,
      );
    }
    return count <= maxRows;
  }
}
