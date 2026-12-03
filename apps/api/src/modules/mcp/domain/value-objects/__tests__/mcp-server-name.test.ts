import { describe, expect, it } from 'vitest';
import { InvalidMcpServerNameError, McpServerName } from '../mcp-server-name.js';

describe('McpServerName', () => {
  it.each(['github', 'a', 'docs-2', 'a'.repeat(32)])('accepts %s', (name) => {
    expect(McpServerName.of(name).value).toBe(name);
  });

  it.each([
    '',
    'Github',
    '1docs',
    '-docs',
    'my_server',
    'my server',
    'docs.v2',
    'a'.repeat(33),
    ' docs',
    'docs\n',
  ])('refuses %j with a reason', (name) => {
    expect(() => McpServerName.of(name)).toThrow(InvalidMcpServerNameError);
  });

  it('says what a name looks like', () => {
    expect(() => McpServerName.of('My_Server')).toThrow(/lower-case letter/);
  });

  it('is restored from storage as it was kept', () => {
    expect(McpServerName.restore('github').value).toBe('github');
  });
});
