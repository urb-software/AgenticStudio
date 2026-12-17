const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** The farthest expiry the API accepts, in days from now. */
export const MAX_EXPIRY_DAYS = 365;

export type ExpiryChoice = '7' | '30' | '90' | 'custom';

export const DEFAULT_EXPIRY: ExpiryChoice = '30';

/** The `YYYY-MM-DD` of a date in the browser's time zone, for a date input. */
export function dateInputValue(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** The last day a custom expiry can name, as a date input's `max`. */
export function latestCustomDate(now: Date): string {
  return dateInputValue(new Date(now.getTime() + MAX_EXPIRY_DAYS * DAY_MS));
}

/** The first day a custom expiry can name, as a date input's `min`. */
export function earliestCustomDate(now: Date): string {
  return dateInputValue(new Date(now.getTime() + DAY_MS));
}

/**
 * The expiry the form sends, as an ISO date: a preset counts days from now; a custom day ends at
 * midnight, local time, and never passes the API's one-year limit. `null` while a custom day is
 * missing, invalid or not in the future.
 */
export function expiresAtFor(choice: ExpiryChoice, customDate: string, now: Date): string | null {
  if (choice !== 'custom') {
    return new Date(now.getTime() + Number(choice) * DAY_MS).toISOString();
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(customDate);
  if (!match) return null;
  const endOfDay = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59);
  if (Number.isNaN(endOfDay.getTime()) || endOfDay.getTime() <= now.getTime()) return null;
  const latest = now.getTime() + MAX_EXPIRY_DAYS * DAY_MS - MINUTE_MS;
  return new Date(Math.min(endOfDay.getTime(), latest)).toISOString();
}

/** "expires in 5 days": whole days rounded up, so a token that has hours left says 1 day. */
export function expiresInLabel(expiresAt: Date, now: Date): string {
  const days = Math.ceil((expiresAt.getTime() - now.getTime()) / DAY_MS);
  if (days <= 0) return 'expired';
  return `expires in ${days} ${days === 1 ? 'day' : 'days'}`;
}
