import { describe, expect, it } from 'vitest';
import { RunMcpTokens } from '../run-mcp-tokens.js';

describe('RunMcpTokens', () => {
  it('holds the token of each server that has one, by name', () => {
    const tokens = RunMcpTokens.of([
      { name: 'wiki', token: null },
      { name: 'docs', token: 'fake-token-1' },
      { name: 'zed', token: 'fake-token-2' },
    ]);

    expect(tokens.isEmpty).toBe(false);
    expect(tokens.forServer('docs')).toBe('fake-token-1');
    expect(tokens.forServer('wiki')).toBeUndefined();
    expect(tokens.values()).toEqual(['fake-token-1', 'fake-token-2']);
  });

  it('is empty when no server has a token', () => {
    expect(RunMcpTokens.of([{ name: 'wiki', token: null }]).isEmpty).toBe(true);
    expect(RunMcpTokens.of([]).isEmpty).toBe(true);
  });

  it('goes to text and back unchanged', () => {
    const tokens = RunMcpTokens.of([{ name: 'docs', token: 'fake-token-1' }]);

    const back = RunMcpTokens.parse(tokens.serialize());

    expect(back.forServer('docs')).toBe('fake-token-1');
    expect(back.values()).toEqual(['fake-token-1']);
  });

  it.each(['not json', '[]', '{"docs":1}', 'null', '{"docs":""}'])(
    'refuses stored text of another form: %s',
    (text) => {
      expect(() => RunMcpTokens.parse(text)).toThrow();
    },
  );

  it('never says a token in the error for text it refuses', () => {
    let message = '';
    try {
      RunMcpTokens.parse('{"docs":"fake-token-1","wiki":1}');
    } catch (error) {
      message = String(error);
    }

    expect(message).not.toContain('fake-token-1');
  });
});
