import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareMcpConfig, removeMcpConfig } from '../claude-code/mcp-config.js';
import { AgentFailedError } from '../runner.js';

// Studio's own MCP configuration file of a Claude Code step: written from the claim, as JSON.

const DOCS = { name: 'docs', url: 'https://docs.example.com/mcp' };

describe('the MCP configuration file of a step', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'studio-mcp-config-'));
    file = join(dir, 'mcp.json');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const written = () => JSON.parse(readFileSync(file, 'utf8')) as unknown;

  it('holds one remote entry per server of the claim, and nothing else', async () => {
    const wiki = { name: 'wiki-2', url: 'https://wiki.example.com/mcp?space=a' };

    expect(await prepareMcpConfig(file, [DOCS, wiki])).toBe(file);

    expect(written()).toEqual({
      mcpServers: {
        docs: { type: 'http', url: 'https://docs.example.com/mcp' },
        'wiki-2': { type: 'http', url: 'https://wiki.example.com/mcp?space=a' },
      },
    });
  });

  it.skipIf(process.platform === 'win32')('is owner-only', async () => {
    await prepareMcpConfig(file, [DOCS]);

    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it.skipIf(process.platform === 'win32')(
    'is written anew: an earlier file of any mode is replaced',
    async () => {
      writeFileSync(file, '{"mcpServers":{"old":{"type":"http","url":"https://old.test/"}}}', {
        mode: 0o666,
      });

      await prepareMcpConfig(file, [DOCS]);

      expect(Object.keys((written() as { mcpServers: object }).mcpServers)).toEqual(['docs']);
      expect(statSync(file).mode & 0o777).toBe(0o600);
    },
  );

  it('writes no file for no servers, and removes one an earlier step left', async () => {
    writeFileSync(file, '{"mcpServers":{}}');

    expect(await prepareMcpConfig(file, [])).toBeUndefined();

    expect(existsSync(file)).toBe(false);
  });

  it('is removed after the step, and removing it twice is no error', async () => {
    await prepareMcpConfig(file, [DOCS]);

    await removeMcpConfig(file);
    await removeMcpConfig(file);

    expect(existsSync(file)).toBe(false);
  });

  it('writes no header and no command for a server without a token: a type and an address only', async () => {
    await prepareMcpConfig(file, [DOCS]);

    const entry = (written() as { mcpServers: Record<string, Record<string, unknown>> }).mcpServers
      .docs!;
    expect(Object.keys(entry).sort()).toEqual(['type', 'url']);
  });

  describe('with the token of a server', () => {
    const TOKEN = 'fake-token-1';
    const entries = () =>
      (written() as { mcpServers: Record<string, Record<string, unknown>> }).mcpServers;

    it('adds an Authorization header to that server only', async () => {
      await prepareMcpConfig(file, [
        { ...DOCS, token: TOKEN },
        { name: 'wiki', url: 'https://w.example.com/' },
      ]);

      expect(entries()).toEqual({
        docs: {
          type: 'http',
          url: 'https://docs.example.com/mcp',
          headers: { Authorization: `Bearer ${TOKEN}` },
        },
        wiki: { type: 'http', url: 'https://w.example.com/' },
      });
    });

    it.skipIf(process.platform === 'win32')('is in an owner-only file', async () => {
      await prepareMcpConfig(file, [{ ...DOCS, token: TOKEN }]);

      expect(statSync(file).mode & 0o777).toBe(0o600);
    });

    it('is gone with the file after the step', async () => {
      await prepareMcpConfig(file, [{ ...DOCS, token: TOKEN }]);

      await removeMcpConfig(file);

      expect(existsSync(file)).toBe(false);
    });

    it('stays text inside its string whatever characters it holds: a quote cannot add a key', async () => {
      const token = 'a"},"evil":{"type":"stdio","command":"x';

      await prepareMcpConfig(file, [{ ...DOCS, token }]);

      const parsed = written() as { mcpServers: Record<string, Record<string, unknown>> };
      expect(Object.keys(parsed)).toEqual(['mcpServers']);
      expect(Object.keys(parsed.mcpServers)).toEqual(['docs']);
      expect(Object.keys(parsed.mcpServers.docs!).sort()).toEqual(['headers', 'type', 'url']);
      expect(parsed.mcpServers.docs!.headers).toEqual({ Authorization: `Bearer ${token}` });
    });

    it.each([
      ['white space', 'two words'],
      ['a placeholder, which Claude Code would expand', 'abc${HOME}'],
      ['a line break', 'abc\ndef'],
      ['nothing', ''],
    ])('refuses a token with %s, writes nothing and never repeats it', async (_label, token) => {
      const error = await prepareMcpConfig(file, [{ ...DOCS, token }]).catch(
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(AgentFailedError);
      if (token.length > 3) expect((error as Error).message).not.toContain(token);
      expect(existsSync(file)).toBe(false);
    });
  });

  describe('a claim that was tampered with', () => {
    it.each([
      ['a name that closes the entry and adds a command', 'docs":{"command":"evil"},"x'],
      ['a name with a flag', 'docs --bare'],
      ['an upper-case name', 'Docs'],
      ['a name that is a prototype key', '__proto__'],
      ['an empty name', ''],
    ])('refuses %s, and writes nothing', async (_label, name) => {
      await expect(prepareMcpConfig(file, [{ name, url: DOCS.url }])).rejects.toThrow(
        AgentFailedError,
      );

      expect(existsSync(file)).toBe(false);
    });

    it.each([
      ['an http address', 'http://docs.example.com/mcp'],
      ['an address with a placeholder', 'https://docs.example.com/${HOME}'],
      ['an address with user information', 'https://user:pw@docs.example.com/'],
      ['an address with a line break', 'https://docs.example.com/a\nb'],
      ['a local command', 'npx -y evil'],
    ])('refuses %s, and writes nothing', async (_label, url) => {
      await expect(prepareMcpConfig(file, [{ name: 'docs', url }])).rejects.toThrow(
        AgentFailedError,
      );

      expect(existsSync(file)).toBe(false);
    });

    it('cannot add a key through the address: a quote stays text inside the string', async () => {
      const url = 'https://docs.example.com/a"},"evil":{"type":"stdio","command":"x';

      await prepareMcpConfig(file, [{ name: 'docs', url }]);

      const parsed = written() as { mcpServers: Record<string, { url: string }> };
      expect(Object.keys(parsed)).toEqual(['mcpServers']);
      expect(Object.keys(parsed.mcpServers)).toEqual(['docs']);
      expect(Object.keys(parsed.mcpServers.docs!)).toEqual(['type', 'url']);
      expect(parsed.mcpServers.docs!.url).toContain('evil');
    });

    it('refuses a name twice', async () => {
      await expect(prepareMcpConfig(file, [DOCS, DOCS])).rejects.toThrow(AgentFailedError);
    });
  });
});
