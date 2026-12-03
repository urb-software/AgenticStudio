import { describe, expect, it } from 'vitest';
import { RunMcpServers } from '../run-mcp-servers.js';

const DOCS = { name: 'docs', url: 'https://docs.example.com/mcp' };
const WIKI = { name: 'wiki', url: 'https://wiki.example.com/mcp' };

describe('RunMcpServers', () => {
  it('takes the servers by name, none known to answer yet', () => {
    expect(RunMcpServers.taken([WIKI, DOCS]).toData()).toEqual([
      { ...DOCS, reachable: null },
      { ...WIKI, reachable: null },
    ]);
  });

  it('hands the claim name and address only, and nothing for no servers', () => {
    expect(RunMcpServers.taken([DOCS]).forClaim()).toEqual([DOCS]);
    expect(RunMcpServers.none().forClaim()).toEqual([]);
  });

  describe('tokens', () => {
    const WITH_TOKEN = { ...DOCS, token: 'fake-token-1' };

    it('notes which servers had a token and holds none of them', () => {
      const taken = RunMcpServers.taken([WIKI, WITH_TOKEN, { ...WIKI, name: 'zed', token: null }]);

      expect(taken.toData()).toEqual([
        { ...DOCS, reachable: null, hasToken: true },
        { ...WIKI, reachable: null },
        { ...WIKI, name: 'zed', reachable: null },
      ]);
      expect(JSON.stringify(taken.toData())).not.toContain('fake-token-1');
      expect(taken.hasTokens).toBe(true);
      expect(RunMcpServers.taken([WIKI]).hasTokens).toBe(false);
      expect(RunMcpServers.none().hasTokens).toBe(false);
    });

    it('never hands the claim a token, only name and address', () => {
      expect(RunMcpServers.taken([WITH_TOKEN]).forClaim()).toEqual([DOCS]);
    });

    it('keeps the note through a reported status and a restore', () => {
      const reported = RunMcpServers.taken([WITH_TOKEN]).withStatuses([
        { name: 'docs', status: 'connected' },
      ]);

      expect(reported.toData()).toEqual([{ ...DOCS, reachable: true, hasToken: true }]);
      expect(RunMcpServers.restore(reported.toData()).hasTokens).toBe(true);
    });

    it('treats a server recorded before tokens existed as one without a token', () => {
      expect(RunMcpServers.restore([{ ...DOCS, reachable: null }]).hasTokens).toBe(false);
    });
  });

  it('keeps what a step reported: connected answers, failed ones do not, the rest say nothing', () => {
    const taken = RunMcpServers.taken([DOCS, WIKI, { name: 'zed', url: 'https://z.example.com/' }]);

    const reported = taken.withStatuses([
      { name: 'docs', status: 'connected' },
      { name: 'wiki', status: 'failed' },
      { name: 'zed', status: 'pending' },
    ]);

    expect(reported.toData().map((server) => server.reachable)).toEqual([true, false, null]);
  });

  it('forgets nothing when a later step does not say, and a later report replaces an earlier one', () => {
    const first = RunMcpServers.taken([DOCS]).withStatuses([{ name: 'docs', status: 'connected' }]);

    expect(first.withStatuses([{ name: 'docs', status: 'unknown' }]).toData()[0]?.reachable).toBe(
      true,
    );
    expect(
      first.withStatuses([{ name: 'docs', status: 'needs_auth' }]).toData()[0]?.reachable,
    ).toBe(false);
    expect(first.withStatuses([]).toData()[0]?.reachable).toBe(true);
  });

  it('never adds a server a report names that the Run does not have', () => {
    const reported = RunMcpServers.taken([DOCS]).withStatuses([
      { name: 'intruder', status: 'connected' },
    ]);

    expect(reported.toData()).toEqual([{ ...DOCS, reachable: null }]);
  });
});
