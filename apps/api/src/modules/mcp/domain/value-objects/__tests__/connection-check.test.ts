import { describe, expect, it } from 'vitest';
import { ConnectionCheck } from '../connection-check.js';
import { McpTool } from '../mcp-tool.js';

const AT = new Date('2026-12-03T10:00:00.000Z');

describe('McpTool', () => {
  it('keeps a name and a description', () => {
    expect(McpTool.of('search', 'Looks things up').toData()).toEqual({
      name: 'search',
      description: 'Looks things up',
    });
  });

  it('cuts a description over the limit and marks the cut', () => {
    const tool = McpTool.of('search', 'x'.repeat(McpTool.MAX_DESCRIPTION_LENGTH + 500));

    expect(Array.from(tool.description)).toHaveLength(McpTool.MAX_DESCRIPTION_LENGTH);
    expect(tool.description.endsWith('…')).toBe(true);
  });

  it('keeps a description of exactly the limit whole', () => {
    const description = 'y'.repeat(McpTool.MAX_DESCRIPTION_LENGTH);

    expect(McpTool.of('search', description).description).toBe(description);
  });

  it('cuts by characters, never in the middle of one', () => {
    const tool = McpTool.of('search', '😀'.repeat(McpTool.MAX_DESCRIPTION_LENGTH + 1));

    expect(Array.from(tool.description)).toHaveLength(McpTool.MAX_DESCRIPTION_LENGTH);
    expect(tool.description).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it('keeps markup as the plain text it is', () => {
    const description = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';

    expect(McpTool.of('search', description).description).toBe(description);
  });
});

describe('ConnectionCheck', () => {
  it('an answered check lists the tools and has no reason', () => {
    const check = ConnectionCheck.answered(AT, [{ name: 'search', description: 'Looks up' }]);

    expect(check.toData()).toEqual({
      at: AT,
      ok: true,
      reason: null,
      tools: [{ name: 'search', description: 'Looks up' }],
    });
  });

  it('a failed check has a reason and no tools', () => {
    const check = ConnectionCheck.failed(AT, 'The connection was refused.');

    expect(check.toData()).toEqual({
      at: AT,
      ok: false,
      reason: 'The connection was refused.',
      tools: [],
    });
  });

  it('keeps at most the most tools a check holds, in the order they came', () => {
    const tools = Array.from({ length: ConnectionCheck.MAX_TOOLS + 30 }, (_, index) => ({
      name: `tool-${index}`,
      description: '',
    }));

    const check = ConnectionCheck.answered(AT, tools);

    expect(check.tools).toHaveLength(ConnectionCheck.MAX_TOOLS);
    expect(check.tools[0]?.name).toBe('tool-0');
  });

  it('leaves out a tool with no name, and cuts a name over the limit like a description', () => {
    const long = 'n'.repeat(McpTool.MAX_NAME_LENGTH + 40);
    const check = ConnectionCheck.answered(AT, [
      { name: '', description: 'no name' },
      { name: long, description: 'long name' },
      { name: 'ok', description: 'fine' },
    ]);

    expect(check.tools.map((tool) => tool.description)).toEqual(['long name', 'fine']);
    const cut = check.tools[0]?.name ?? '';
    expect(Array.from(cut)).toHaveLength(McpTool.MAX_NAME_LENGTH);
    expect(cut.endsWith('…')).toBe(true);
  });

  it('keeps a name of exactly the limit whole', () => {
    const name = 'n'.repeat(McpTool.MAX_NAME_LENGTH);

    expect(McpTool.of(name, '').name).toBe(name);
  });

  it('cuts the list to 200 after leaving out the tools it cannot keep', () => {
    const listed = [
      ...Array.from({ length: 10 }, () => ({ name: '', description: '' })),
      ...Array.from({ length: 205 }, (_, index) => ({ name: `t${index}`, description: '' })),
    ];

    const check = ConnectionCheck.answered(AT, listed);

    expect(check.tools).toHaveLength(ConnectionCheck.MAX_TOOLS);
    expect(check.tools[0]?.name).toBe('t0');
  });

  it('cuts a long reason and keeps it as text of its own', () => {
    const check = ConnectionCheck.failed(AT, 'r'.repeat(ConnectionCheck.MAX_REASON_LENGTH + 50));

    expect(Array.from(check.reason ?? '')).toHaveLength(ConnectionCheck.MAX_REASON_LENGTH);
  });

  it('is restored from what the store holds', () => {
    const data = {
      at: AT,
      ok: true,
      reason: null,
      tools: [{ name: 'a', description: 'b' }],
    };

    expect(ConnectionCheck.restore(data).toData()).toEqual(data);
  });
});
