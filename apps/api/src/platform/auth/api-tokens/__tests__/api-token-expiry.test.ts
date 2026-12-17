import { describe, expect, it } from 'vitest';
import { checkExpiry, MAX_EXPIRY_DAYS } from '../api-token-expiry.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const inDays = (days: number, extraMs = 0) =>
  new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000 + extraMs);

describe('the expiry of an API token', () => {
  it.each([
    ['one second from now', inDays(0, 1000)],
    ['30 days from now', inDays(30)],
    ['exactly 365 days from now', inDays(MAX_EXPIRY_DAYS)],
  ])('accepts %s', (_label, expiresAt) => {
    expect(checkExpiry(expiresAt, NOW)).toEqual({ ok: true });
  });

  it.each([
    ['now', NOW],
    ['the past', inDays(-1)],
  ])('refuses %s', (_label, expiresAt) => {
    expect(checkExpiry(expiresAt, NOW)).toEqual({
      ok: false,
      message: 'Choose an expiry in the future.',
    });
  });

  it('refuses a date more than 365 days away', () => {
    expect(checkExpiry(inDays(MAX_EXPIRY_DAYS, 1), NOW)).toEqual({
      ok: false,
      message: 'Choose an expiry at most 1 year from now.',
    });
  });

  it('refuses an invalid date', () => {
    expect(checkExpiry(new Date('nope'), NOW).ok).toBe(false);
  });
});
