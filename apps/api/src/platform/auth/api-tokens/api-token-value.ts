import { createHash, randomBytes } from 'node:crypto';

const PREFIX = 'sat_';
const DISPLAY_LENGTH = 8;

/** A new token value: `sat_` and 32 random bytes in base64url. It exists only to be returned once. */
export function generateApiTokenValue(): string {
  return `${PREFIX}${randomBytes(32).toString('base64url')}`;
}

/** The only form Studio stores of a value: its SHA-256 digest in hex. */
export function hashApiTokenValue(value: string): string {
  // The value is 32 random bytes, not a password, so a fast hash is correct.
  return createHash('sha256').update(value).digest('hex');
}

/** The first 8 characters of a value, kept for display. */
export function prefixOf(value: string): string {
  return value.slice(0, DISPLAY_LENGTH);
}
