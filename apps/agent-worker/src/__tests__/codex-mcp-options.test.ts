import { mcpServerClaimListSchema } from '@agentic-studio/contracts';
import { describe, expect, it } from 'vitest';
import { codexMcpArguments, tomlBasicString } from '../codex/mcp-options.js';
import { codexResumeArguments, codexStartArguments, codexStepFiles } from '../codex/cli-options.js';
import { AgentFailedError } from '../runner.js';

// The per-step `-c` options that give a Codex step the Project's MCP servers (compliance record,
// amendment 2026-12-03): one argv element per option, never a file, never a shell.

const files = codexStepFiles('/data/runs/r1');
const DOCS = { name: 'docs', url: 'https://docs.example.com/mcp' };
const WIKI = { name: 'wiki', url: 'https://wiki.example.com/v1?x=1' };

describe('the TOML basic string of an MCP option value', () => {
  it('quotes a plain value as it is', () => {
    expect(tomlBasicString('https://docs.example.com/mcp')).toBe('"https://docs.example.com/mcp"');
  });

  it('escapes the backslash and the quote', () => {
    expect(tomlBasicString('a\\b"c')).toBe('"a\\\\b\\"c"');
  });

  it('escapes every control character, so a value cannot end its line or its string', () => {
    expect(tomlBasicString('a\nb\rc\td\u0008e\u000cf')).toBe('"a\\nb\\rc\\td\\be\\ff"');
    expect(tomlBasicString('\u0000\u001f\u007f')).toBe('"\\u0000\\u001f\\u007f"');
  });

  it('never leaves a raw control character or an unescaped quote inside the quotes', () => {
    for (let code = 0; code < 0x80; code++) {
      const inner = tomlBasicString(`x${String.fromCharCode(code)}y`).slice(1, -1);
      // eslint-disable-next-line no-control-regex
      expect(inner).not.toMatch(/[\u0000-\u001f\u007f]/);
      const rest = inner.replaceAll('\\\\', '').replace(/\\(?:["btnfr]|u[0-9a-f]{4})/g, '');
      expect(rest).not.toMatch(/["\\]/);
    }
  });
});

describe('the arguments for the servers of a claim', () => {
  it('adds the address and the approval mode of each server, each option its own element', () => {
    expect(codexMcpArguments([DOCS, WIKI])).toEqual([
      '-c',
      'mcp_servers.docs.url="https://docs.example.com/mcp"',
      '-c',
      'mcp_servers.docs.default_tools_approval_mode="approve"',
      '-c',
      'mcp_servers.wiki.url="https://wiki.example.com/v1?x=1"',
      '-c',
      'mcp_servers.wiki.default_tools_approval_mode="approve"',
    ]);
  });

  it('adds nothing for no servers', () => {
    expect(codexMcpArguments([])).toEqual([]);
  });

  it('sets no token, no command and no other key', () => {
    const text = codexMcpArguments([DOCS]).join('\n');
    expect(text).not.toMatch(/bearer|command|args|env|http_headers/);
  });

  it.each([
    ['a name that adds a key', { name: 'x.command="sh" #', url: DOCS.url }],
    ['a name with a quote', { name: 'a"b', url: DOCS.url }],
    ['a name with a newline', { name: 'a\nb', url: DOCS.url }],
    ['a name with a bracket', { name: 'a]b', url: DOCS.url }],
    ['a name with a dot', { name: 'a.b', url: DOCS.url }],
    ['an address with a quote', { name: 'docs', url: 'https://x.example.com/"\nx.command="sh"' }],
    ['an address with a newline', { name: 'docs', url: 'https://x.example.com/\nx=1' }],
    ['an address with user info', { name: 'docs', url: 'https://user:pw@x.example.com/' }],
    ['an address that is not https', { name: 'docs', url: 'http://x.example.com/' }],
  ])('refuses %s before a step starts, as the shared schema does', (_label, server) => {
    expect(mcpServerClaimListSchema.safeParse([server]).success).toBe(false);
    expect(() => codexMcpArguments([server])).toThrow(AgentFailedError);
  });

  it('refuses a name twice', () => {
    expect(() => codexMcpArguments([DOCS, DOCS])).toThrow(AgentFailedError);
  });
});

describe('the Codex command with servers', () => {
  const base = { workingCopy: '/w', sandbox: 'workspace-write', files } as const;

  it('puts the server options after the approval policy and before the rest, on a first step', () => {
    const plain = codexStartArguments(base);
    const args = codexStartArguments({ ...base, mcpServers: [DOCS] });

    expect(args).toEqual([...plain.slice(0, 8), ...codexMcpArguments([DOCS]), ...plain.slice(8)]);
    expect(args.slice(0, 8)).toEqual([
      'exec',
      '--json',
      '--cd',
      '/w',
      '--sandbox',
      'workspace-write',
      '-c',
      'approval_policy="never"',
    ]);
  });

  it('gives a resumed step the same options', () => {
    const resume = { ...base, sessionRef: 'sess-1' };
    const plain = codexResumeArguments(resume);
    const args = codexResumeArguments({ ...resume, mcpServers: [DOCS, WIKI] });

    expect(args).toEqual([
      ...plain.slice(0, 8),
      ...codexMcpArguments([DOCS, WIKI]),
      ...plain.slice(8),
    ]);
    expect(args.slice(-3)).toEqual(['resume', 'sess-1', '-']);
  });

  it('is exactly as before for no servers, empty or not given', () => {
    expect(codexStartArguments({ ...base, mcpServers: [] })).toEqual(codexStartArguments(base));
    expect(codexResumeArguments({ ...base, sessionRef: 's', mcpServers: [] })).toEqual(
      codexResumeArguments({ ...base, sessionRef: 's' }),
    );
  });

  it('never loosens the sandbox or the approval policy', () => {
    const args = codexStartArguments({ ...base, mcpServers: [DOCS] });
    expect(args.join(' ')).not.toMatch(/danger|bypass|approve-for-me|trust|never.*never/);
    expect(args.filter((arg) => arg === '--sandbox')).toHaveLength(1);
    expect(args.filter((arg) => arg.startsWith('approval_policy'))).toEqual([
      'approval_policy="never"',
    ]);
  });
});
