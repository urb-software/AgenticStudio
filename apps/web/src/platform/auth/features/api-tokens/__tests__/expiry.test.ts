import { describe, expect, it } from 'vitest';
import { expiresAtFor, expiresInLabel, latestCustomDate } from '../expiry';

const NOW = new Date(2026, 11, 17, 10, 0, 0);
const DAY = 86_400_000;

describe('the expiry the form sends', () => {
  it.each([
    ['7', 7],
    ['30', 30],
    ['90', 90],
  ] as const)('puts a %s day preset that many days from now', (choice, days) => {
    expect(expiresAtFor(choice, '', NOW)).toBe(new Date(NOW.getTime() + days * DAY).toISOString());
  });

  it('ends a custom day at the end of that day, local time', () => {
    const at = expiresAtFor('custom', '2027-01-15', NOW);

    expect(at).toBe(new Date(2027, 0, 15, 23, 59, 59).toISOString());
  });

  it('keeps the last allowed day inside the API limit of 365 days', () => {
    const last = latestCustomDate(NOW);

    const at = new Date(expiresAtFor('custom', last, NOW)!);

    expect(at.getTime()).toBeLessThanOrEqual(NOW.getTime() + 365 * DAY);
    expect(at.getTime()).toBeGreaterThan(NOW.getTime() + 364 * DAY);
  });

  it.each([
    ['no date', ''],
    ['a date that is not one', 'soon'],
    ['today, whose end is the past or too near to be a day', '2026-12-16'],
  ])('has no expiry for %s', (_label, date) => {
    expect(expiresAtFor('custom', date, NOW)).toBeNull();
  });
});

describe('the expires-in label', () => {
  it('counts whole days, rounded up', () => {
    expect(expiresInLabel(new Date(NOW.getTime() + 30 * DAY), NOW)).toBe('expires in 30 days');
    expect(expiresInLabel(new Date(NOW.getTime() + 2.2 * DAY), NOW)).toBe('expires in 3 days');
  });

  it('says 1 day for a token with hours left', () => {
    expect(expiresInLabel(new Date(NOW.getTime() + 3_600_000), NOW)).toBe('expires in 1 day');
  });

  it('says expired once the time has passed', () => {
    expect(expiresInLabel(new Date(NOW.getTime() - 1), NOW)).toBe('expired');
  });
});
