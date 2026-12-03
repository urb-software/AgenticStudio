import { describe, expect, it } from 'vitest';
import { InvalidMcpServerUrlError, McpServerUrl } from '../mcp-server-url.js';

describe('McpServerUrl', () => {
  it.each([
    ['https://mcp.example.com/mcp', 'https://mcp.example.com/mcp'],
    ['https://mcp.example.com', 'https://mcp.example.com/'],
    ['HTTPS://MCP.Example.com:8443/a/b?x=1', 'https://mcp.example.com:8443/a/b?x=1'],
    ['  https://mcp.example.com/mcp  ', 'https://mcp.example.com/mcp'],
  ])('accepts %j as %s', (raw, expected) => {
    expect(McpServerUrl.of(raw).value).toBe(expected);
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['not-a-url', 'malformed'],
    ['https://', 'malformed'],
    ['/relative/path', 'malformed'],
    ['http://mcp.example.com/mcp', 'not_https'],
    ['ftp://mcp.example.com', 'not_https'],
    ['javascript:alert(1)', 'not_https'],
    ['https://user:secret@mcp.example.com/mcp', 'user_info'],
    ['https://user@mcp.example.com/mcp', 'user_info'],
    ['https://@mcp.example.com/mcp', 'user_info'],
    ['https://mcp.example.com/mcp#section', 'fragment'],
    ['https://mcp.example.com/mcp#', 'fragment'],
    // Full-width characters in the host become ASCII when the address is normalized.
    ['https://a＄｛HOME}.example/mcp', 'placeholder'],
    ['https://＄｛HOME｝.example/mcp', 'placeholder'],
    ['https://a　b.example/mcp', 'forbidden_character'],
    ['https://a b.example/mcp', 'forbidden_character'],
    ['https://mcp.example.com/${TOKEN}', 'placeholder'],
    ['https://mcp.example.com/mcp?key=${KEY}', 'placeholder'],
    ['https://${HOST}/mcp', 'placeholder'],
    ['https://mcp.example.com/a b', 'forbidden_character'],
    ['https://mcp.example.com/a\tb', 'forbidden_character'],
    ['https://mcp.example.com/a\nb', 'forbidden_character'],
    ['https://mcp.example.com/a\u0000b', 'forbidden_character'],
    ['https://mcp.example.com/a\u007fb', 'forbidden_character'],
    [`https://mcp.example.com/${'a'.repeat(2048)}`, 'too_long'],
  ])('refuses %j for the reason %s', (raw, reason) => {
    expect(() => McpServerUrl.of(raw)).toThrow(
      expect.objectContaining({ name: 'InvalidMcpServerUrlError', reason }),
    );
    expect(() => McpServerUrl.of(raw)).toThrow(InvalidMcpServerUrlError);
  });

  it('accepts an address of exactly the longest length', () => {
    const prefix = 'https://mcp.example.com/';
    const raw = prefix + 'a'.repeat(McpServerUrl.MAX_LENGTH - prefix.length);

    expect(McpServerUrl.of(raw).value).toHaveLength(McpServerUrl.MAX_LENGTH);
  });

  it('is restored from storage as it was kept', () => {
    expect(McpServerUrl.restore('https://mcp.example.com/mcp').value).toBe(
      'https://mcp.example.com/mcp',
    );
  });
});
