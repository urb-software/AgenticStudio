import { describe, expect, it } from 'vitest';
import { McpServerLimit } from '../mcp-server-limit.js';

describe('McpServerLimit', () => {
  it('allows 50 servers', () => {
    expect(McpServerLimit.standard().max).toBe(50);
  });

  it('allows another server while there is room and refuses it at the limit', () => {
    const limit = McpServerLimit.standard();

    expect(limit.allowsAnother(0)).toBe(true);
    expect(limit.allowsAnother(49)).toBe(true);
    expect(limit.allowsAnother(50)).toBe(false);
    expect(limit.allowsAnother(51)).toBe(false);
  });
});
