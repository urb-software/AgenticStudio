import { describe, expect, it } from 'vitest';
import { InvalidMcpServerTokenError, McpServerToken } from '../mcp-server-token.js';

describe('McpServerToken', () => {
  it.each(['fake-token-1', 'a', 'a'.repeat(4096), 'abc$def', 'a.b_c~d=e/f+g'])(
    'accepts %s',
    (token) => {
      expect(McpServerToken.of(token).value).toBe(token);
    },
  );

  it.each([
    '',
    'a'.repeat(4097),
    'two words',
    'tab\there',
    'line\nbreak',
    'café',
    'bell\u0007',
    'abc${HOME}',
  ])('refuses %j with a reason that never holds the token', (token) => {
    let thrown: unknown;
    try {
      McpServerToken.of(token);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(InvalidMcpServerTokenError);
    const message = (thrown as Error).message;
    expect(message.length).toBeGreaterThan(0);
    if (token.length > 4) expect(message).not.toContain(token);
  });
});
