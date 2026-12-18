import { describe, expect, it } from 'vitest';
import { generateApiTokenValue, hashApiTokenValue, prefixOf } from '../api-token-value.js';

describe('an API token value', () => {
  it('is sat_ followed by 32 random bytes in base64url', () => {
    const value = generateApiTokenValue();

    expect(value).toMatch(/^sat_[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(value.slice(4), 'base64url')).toHaveLength(32);
  });

  it('differs on every call', () => {
    const values = new Set(Array.from({ length: 50 }, () => generateApiTokenValue()));

    expect(values.size).toBe(50);
  });

  it('is displayed by its first 8 characters', () => {
    expect(prefixOf('sat_AbCdEfGhIjKl')).toBe('sat_AbCd');
  });

  it('is stored as the SHA-256 hex digest of the whole value', () => {
    // sha256("sat_test") computed independently with `printf sat_test | sha256sum`.
    expect(hashApiTokenValue('sat_test')).toBe(
      '9002f9057214596a805cf939c3e26c1e85d61a298c6f5a8abff6dbe57db6a00f',
    );
  });
});
