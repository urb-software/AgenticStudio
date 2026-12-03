import { describe, expect, it } from 'vitest';
import { type RestoreData } from '../../../../../__tests__/restore-data.js';
import { ConnectionCheck } from '../../value-objects/connection-check.js';
import { McpServerName } from '../../value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../value-objects/mcp-server-url.js';
import { McpServer } from '../mcp-server.js';

const NOW = new Date('2026-12-03T10:00:00.000Z');
const LATER = new Date('2026-12-03T11:00:00.000Z');
const ID = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const url = (value: string) => McpServerUrl.of(value);

const STORED: RestoreData<typeof McpServer> = {
  id: ID,
  name: 'docs',
  url: 'https://mcp.example.com/mcp',
  lastCheck: { at: NOW, ok: true, reason: null, tools: [{ name: 'search', description: 'Find' }] },
  createdAt: NOW,
};

describe('McpServer', () => {
  it('is created without a check', () => {
    const server = McpServer.create(
      ID,
      McpServerName.of('docs'),
      url('https://mcp.example.com/mcp'),
      NOW,
    );

    expect(server.lastCheck).toBeNull();
    expect(server.createdAt).toEqual(NOW);
    expect(server.name.value).toBe('docs');
  });

  it('is restored with its last check', () => {
    const server = McpServer.restore(STORED);

    expect(server.url.value).toBe(STORED.url);
    expect(server.lastCheck?.tools).toHaveLength(1);
  });

  it('keeps the last check when only the name changes', () => {
    const edited = McpServer.restore(STORED).edited({ name: McpServerName.of('manuals') });

    expect(edited.name.value).toBe('manuals');
    expect(edited.lastCheck).not.toBeNull();
  });

  it('clears the last check when the address changes', () => {
    const edited = McpServer.restore(STORED).edited({ url: url('https://other.example.com/mcp') });

    expect(edited.url.value).toBe('https://other.example.com/mcp');
    expect(edited.lastCheck).toBeNull();
  });

  it('keeps the last check when the address is given again unchanged', () => {
    const edited = McpServer.restore(STORED).edited({ url: url(STORED.url) });

    expect(edited.lastCheck).not.toBeNull();
  });

  it('records a check of the address it has', () => {
    const server = McpServer.restore({ ...STORED, lastCheck: null });
    const check = ConnectionCheck.failed(LATER, 'The connection was refused.');

    const checked = server.withCheck(check, url(STORED.url));

    expect(checked.lastCheck?.ok).toBe(false);
    expect(checked.lastCheck?.at).toEqual(LATER);
  });

  it('drops a check of an address it no longer has', () => {
    const server = McpServer.restore({ ...STORED, lastCheck: null });
    const check = ConnectionCheck.answered(LATER, []);

    const checked = server.withCheck(check, url('https://old.example.com/mcp'));

    expect(checked.lastCheck).toBeNull();
  });
});
