/** The farthest expiry a token can have, in days from now. */
export const MAX_EXPIRY_DAYS = 365;

const DAY_MS = 24 * 60 * 60 * 1000;

export type ExpiryCheck = { ok: true } | { ok: false; message: string };

/** Whether `expiresAt` lies in the future and at most {@link MAX_EXPIRY_DAYS} after `now`. */
export function checkExpiry(expiresAt: Date, now: Date): ExpiryCheck {
  const at = expiresAt.getTime();
  if (Number.isNaN(at) || at <= now.getTime()) {
    return { ok: false, message: 'Choose an expiry in the future.' };
  }
  if (at > now.getTime() + MAX_EXPIRY_DAYS * DAY_MS) {
    return { ok: false, message: 'Choose an expiry at most 1 year from now.' };
  }
  return { ok: true };
}
