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
  tokenRef: null,
  createdAt: NOW,
};
const TOKEN_REF = '5b4d0e3a-6f7c-4d8e-9f9a-0b1c2d3e4f5a';
const OTHER_TOKEN_REF = '6c5e1f4b-7a8d-4e9f-8a0b-1c2d3e4f5a6b';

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

  describe('its token', () => {
    it('has none unless created or restored with a reference', () => {
      const bare = McpServer.create(ID, McpServerName.of('docs'), url(STORED.url), NOW);
      const keeping = McpServer.create(
        ID,
        McpServerName.of('docs'),
        url(STORED.url),
        NOW,
        TOKEN_REF,
      );

      expect(bare.hasToken).toBe(false);
      expect(bare.tokenRef).toBeNull();
      expect(keeping.hasToken).toBe(true);
      expect(McpServer.restore({ ...STORED, tokenRef: TOKEN_REF }).tokenRef).toBe(TOKEN_REF);
    });

    it('keeps its token when only the name changes', () => {
      const server = McpServer.restore({ ...STORED, tokenRef: TOKEN_REF });

      expect(server.edited({ name: McpServerName.of('manuals') }).tokenRef).toBe(TOKEN_REF);
    });

    it('takes another token and clears the last check, which was made with the other', () => {
      const edited = McpServer.restore({ ...STORED, tokenRef: TOKEN_REF }).edited({
        tokenRef: OTHER_TOKEN_REF,
      });

      expect(edited.tokenRef).toBe(OTHER_TOKEN_REF);
      expect(edited.lastCheck).toBeNull();
    });

    it('loses its token when it is edited with none, and clears the last check', () => {
      const edited = McpServer.restore({ ...STORED, tokenRef: TOKEN_REF }).edited({
        tokenRef: null,
      });

      expect(edited.hasToken).toBe(false);
      expect(edited.lastCheck).toBeNull();
    });

    it('keeps the last check when the same token is given again', () => {
      const edited = McpServer.restore({ ...STORED, tokenRef: TOKEN_REF }).edited({
        tokenRef: TOKEN_REF,
      });

      expect(edited.lastCheck).not.toBeNull();
    });

    it('keeps its token when a check is recorded', () => {
      const server = McpServer.restore({ ...STORED, tokenRef: TOKEN_REF, lastCheck: null });

      const checked = server.withCheck(ConnectionCheck.answered(LATER, []), url(STORED.url));

      expect(checked.tokenRef).toBe(TOKEN_REF);
    });
  });
});
