import { createHash, createSecretKey, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { claimsApiToken, verifyBearerToken } from '../bearer-token.js';

// The bearer token check, shared by the worker and controller routes; throwaway tokens generated per run, none committed.
const TOKEN = randomBytes(32).toString('base64');
const DIGEST = createSecretKey(createHash('sha256').update(TOKEN).digest());

describe('verifyBearerToken', () => {
  it('accepts the configured token as a Bearer credential', () => {
    expect(verifyBearerToken(DIGEST, `Bearer ${TOKEN}`)).toBe(true);
  });

  it('accepts the scheme in any case (RFC 9110 §11.1)', () => {
    expect(verifyBearerToken(DIGEST, `bearer ${TOKEN}`)).toBe(true);
  });

  it.each([
    ['no header', undefined],
    ['an empty header', ''],
    ['another token', `Bearer ${randomBytes(32).toString('base64')}`],
    ['a prefix of the token', `Bearer ${TOKEN.slice(0, -1)}`],
    ['the token with a suffix', `Bearer ${TOKEN}x`],
    ['the bare token without a scheme', TOKEN],
    ['another scheme', `Basic ${TOKEN}`],
    ['an empty credential', 'Bearer '],
  ])('rejects %s', (_case, header) => {
    expect(verifyBearerToken(DIGEST, header)).toBe(false);
  });

  it('rejects everything when no token is configured (fail closed)', () => {
    expect(verifyBearerToken(null, `Bearer ${TOKEN}`)).toBe(false);
    expect(verifyBearerToken(null, undefined)).toBe(false);
  });
});

describe('claimsApiToken', () => {
  it.each([
    ['the usual form', 'Bearer sat_abc'],
    ['any scheme casing', 'bEaReR sat_abc'],
    ['extra whitespace after the scheme', 'Bearer    sat_abc'],
    ['a malformed value', 'Bearer sat_ x'],
    ['the prefix in capitals (a claim, so it is never a session)', 'Bearer SAT_abc'],
    ['an empty value after the prefix', 'Bearer sat_'],
  ])('claims a token for %s', (_case, header) => {
    expect(claimsApiToken(header)).toBe(true);
  });

  it.each([
    ['no header', undefined],
    ['an empty header', ''],
    ['another scheme', 'Basic sat_abc'],
    ['a value without the prefix', 'Bearer abc'],
    ['leading whitespace', ' Bearer sat_abc'],
    ['no scheme', 'sat_abc'],
    // Node keeps the first of two Authorization headers, so a joined value never arrives; it is
    // still not claimed.
    ['a comma-joined value', 'Bearer abc, Bearer sat_abc'],
  ])('does not claim a token for %s', (_case, header) => {
    expect(claimsApiToken(header)).toBe(false);
  });
});
