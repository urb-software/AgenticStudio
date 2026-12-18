export type ApiTokenStatus = 'active' | 'expired' | 'revoked';

/** The fields that decide whether a token works. */
export interface ApiTokenLifetime {
  revokedAt: Date | null;
  expiresAt: Date;
}

/** Revoked wins over expired. The one rule of "active" the stores and the list share. */
export function statusOf(token: ApiTokenLifetime, now: Date): ApiTokenStatus {
  if (token.revokedAt !== null) return 'revoked';
  return token.expiresAt > now ? 'active' : 'expired';
}

export function isActive(token: ApiTokenLifetime, now: Date): boolean {
  return statusOf(token, now) === 'active';
}
