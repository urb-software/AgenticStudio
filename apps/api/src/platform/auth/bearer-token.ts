import { createHash, type KeyObject, timingSafeEqual } from 'node:crypto';

const BEARER = /^Bearer +(\S+)$/i;
const API_TOKEN_SCHEME = /^Bearer +sat_/i;

/** The credential of a well-formed `Authorization: Bearer` header, if any. Never log it. */
export function bearerValue(authorization?: string): string | undefined {
  return authorization === undefined ? undefined : BEARER.exec(authorization)?.[1];
}

/**
 * Whether the header claims to be an API token (`Bearer sat_…`), well-formed or not. A claim is
 * enough to keep every other credential out of the request: it never falls back to a session.
 */
export function claimsApiToken(authorization?: string): boolean {
  return authorization !== undefined && API_TOKEN_SCHEME.test(authorization);
}

/**
 * Whether `Authorization` carries the bearer token; `expected` is its SHA-256 digest, `null`
 * rejects everything. Digests have equal length, so the comparison is constant-time; never log.
 */
export function verifyBearerToken(expected: KeyObject | null, authorization?: string): boolean {
  const token = bearerValue(authorization);
  if (expected === null || token === undefined) return false;
  const provided = createHash('sha256').update(token).digest();
  return timingSafeEqual(provided, expected.export());
}
