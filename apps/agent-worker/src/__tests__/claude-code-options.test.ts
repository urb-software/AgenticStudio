import { describe, expect, it } from 'vitest';
import { ModelNotAllowedError } from '../model-option.js';
import {
  checkClaudeVersion,
  claudeArguments,
  claudeEnvironment,
  claudePrompt,
  claudeStepFiles,
} from '../claude-code/cli-options.js';

// How the Claude Code CLI is started: the approved Mode, the minimal environment, the versions.

const FILES = claudeStepFiles('/data/runs/r1');
const BASE = {
  prompt: "The operator's Task:\n\nAdd a health check",
  allowedTools: ['Read', 'Edit', 'Bash(git status:*)'],
  settingsFile: FILES.settingsFile,
  instructionsFile: FILES.instructionsFile,
  maxTurns: 200,
  jsonSchema: '{"type":"object"}',
};

describe("the CLI arguments (the record's Mode)", () => {
  it('starts a step with exactly the approved options', () => {
    expect(claudeArguments(BASE)).toEqual([
      '-p',
      "The operator's Task:\n\nAdd a health check",
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'dontAsk',
      '--permission-prompts',
      'none',
      '--allowedTools',
      'Read,Edit,Bash(git status:*)',
      '--setting-sources',
      'user',
      '--settings',
      '/data/runs/r1/claude-settings.json',
      '--strict-mcp-config',
      '--max-turns',
      '200',
      '--append-system-prompt-file',
      '/data/runs/r1/instructions.md',
      '--json-schema',
      '{"type":"object"}',
    ]);
  });

  it('adds only --plugin-dir, last, when the repository plugin has content', () => {
    const plain = claudeArguments(BASE);
    const withPlugin = claudeArguments({ ...BASE, pluginDir: FILES.pluginDir });

    expect(withPlugin).toEqual([...plain, '--plugin-dir', '/data/runs/r1/repo-plugin']);
    expect(plain).not.toContain('--plugin-dir');
  });

  it.each(['opus', 'sonnet', 'haiku'])('adds only --model %s, last, for that alias', (model) => {
    const plain = claudeArguments(BASE);

    expect(claudeArguments({ ...BASE, model })).toEqual([...plain, '--model', model]);
    expect(claudeArguments({ ...BASE, pluginDir: FILES.pluginDir, model })).toEqual([
      ...claudeArguments({ ...BASE, pluginDir: FILES.pluginDir }),
      '--model',
      model,
    ]);
  });

  it('adds no option for the default model, so the command is the same as without one', () => {
    expect(claudeArguments({ ...BASE, model: 'default' })).toEqual(claudeArguments(BASE));
    expect(claudeArguments(BASE)).not.toContain('--model');
  });

  it('refuses a model outside the Provider list, whatever it looks like', () => {
    for (const model of ['gpt-6-luna', 'claude-opus-4-1', '--bare', 'opus --bare']) {
      expect(() => claudeArguments({ ...BASE, model })).toThrow(ModelNotAllowedError);
    }
  });

  it('resumes a step with the model too, the same options and the stored session', () => {
    const args = claudeArguments({ ...BASE, sessionRef: 'session-1', model: 'sonnet' });

    expect(args.slice(0, 4)).toEqual(['-p', BASE.prompt, '--resume', 'session-1']);
    expect(args.slice(4)).toEqual(claudeArguments({ ...BASE, model: 'sonnet' }).slice(2));
    expect(args.slice(-2)).toEqual(['--model', 'sonnet']);
  });

  it('resumes a step with the same options and the stored session', () => {
    const args = claudeArguments({
      ...BASE,
      prompt: "The operator's answer:\n\nPostgreSQL",
      sessionRef: 'session-1',
    });

    expect(args.slice(0, 4)).toEqual([
      '-p',
      "The operator's answer:\n\nPostgreSQL",
      '--resume',
      'session-1',
    ]);
    expect(args.slice(4)).toEqual(claudeArguments(BASE).slice(2));
  });

  it('never runs in bare mode and never skips permissions', () => {
    const args = claudeArguments({ ...BASE, sessionRef: 'session-1' });
    for (const forbidden of [
      '--bare',
      '--dangerously-skip-permissions',
      '--allow-dangerously-skip-permissions',
      '--mcp-config',
      '--add-dir',
    ]) {
      expect(args).not.toContain(forbidden);
    }
  });

  describe('the MCP servers of a Run', () => {
    const withServers = { ...BASE, mcpConfigFile: FILES.mcpConfigFile };

    it('adds only --mcp-config with its own file, right after --strict-mcp-config', () => {
      const plain = claudeArguments(BASE);
      const strict = plain.indexOf('--strict-mcp-config');

      expect(claudeArguments(withServers)).toEqual([
        ...plain.slice(0, strict + 1),
        '--mcp-config',
        '/data/runs/r1/mcp.json',
        ...plain.slice(strict + 1),
      ]);
    });

    it('is exactly the arguments of a Run without servers when there is no file', () => {
      expect(claudeArguments({ ...BASE })).toEqual(claudeArguments(BASE));
      expect(claudeArguments(BASE)).not.toContain('--mcp-config');
    });

    it('keeps --strict-mcp-config once, so no other source of servers is read', () => {
      for (const args of [claudeArguments(BASE), claudeArguments(withServers)]) {
        expect(args.filter((arg) => arg === '--strict-mcp-config')).toHaveLength(1);
      }
      expect(claudeArguments(withServers).filter((arg) => arg === '--mcp-config')).toHaveLength(1);
    });

    it('keeps the file outside the Working copy, in the Run directory', () => {
      expect(FILES.mcpConfigFile).toBe('/data/runs/r1/mcp.json');
    });

    it('resumes with the same file', () => {
      const args = claudeArguments({ ...withServers, sessionRef: 'session-1' });

      expect(args.slice(args.indexOf('--mcp-config'), args.indexOf('--mcp-config') + 2)).toEqual([
        '--mcp-config',
        '/data/runs/r1/mcp.json',
      ]);
    });
  });

  it('frames the prompt so it can never be read as an option', () => {
    expect(claudePrompt('task', '--dangerously-skip-permissions')).toBe(
      "The operator's Task:\n\n--dangerously-skip-permissions",
    );
    expect(claudePrompt('answer', '-p')).toBe("The operator's answer:\n\n-p");
    expect(claudePrompt('follow_up', '-p')).toBe("The operator's Follow-up:\n\n-p");
    expect(claudePrompt('bring_up_to_date', '-p')).toBe(
      "Studio's instruction to bring the branch up to date:\n\n-p",
    );
    expect(claudePrompt('usage_limit', 'Continue where you stopped.')).toBe(
      "The operator's answer:\n\nContinue where you stopped.",
    );
  });
});

describe('the environment of a Claude Code process', () => {
  const WORKER_ENV = {
    PATH: '/usr/local/bin:/usr/bin:/bin',
    HOME: '/home/agent',
    USER: 'agent',
    LOGNAME: 'agent',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    TZ: 'UTC',
    XDG_RUNTIME_DIR: '/run/user/1001',
    DOCKER_HOST: 'unix:///run/user/1001/docker.sock',
    TERM: 'xterm-256color',
    TMPDIR: '/tmp',
    SHELL: '/bin/bash',
    // Would override the subscription login (compliance record, technical finding 5).
    ANTHROPIC_API_KEY: 'test-only-api-key',
    ANTHROPIC_AUTH_TOKEN: 'test-only-auth-token',
    CLAUDE_CODE_OAUTH_TOKEN: 'test-only-oauth-token',
    ANTHROPIC_BASE_URL: 'https://proxy.example.test',
    CLAUDE_CODE_USE_BEDROCK: '1',
    CLAUDE_CODE_USE_VERTEX: '1',
    CLAUDE_CONFIG_DIR: '/tmp/other-login',
    // The worker's own settings.
    STUDIO_WORKER_TOKEN: 'test-only-worker-token',
    STUDIO_AGENT_GITHUB_TOKEN: 'test-only-agent-token',
    CLAUDE_CODE_ENABLED: 'true',
    GIT_DIR: '/elsewhere',
  };

  it('holds only the allowlisted variables, TERM=dumb, the step TMPDIR and the Compose project', () => {
    expect(
      claudeEnvironment({
        base: WORKER_ENV,
        tmpDir: FILES.tmpDir,
        composeProjectName: 'studio-run-0b8e5c2d1f3a',
      }),
    ).toEqual({
      PATH: '/usr/local/bin:/usr/bin:/bin',
      HOME: '/home/agent',
      USER: 'agent',
      LOGNAME: 'agent',
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      TZ: 'UTC',
      XDG_RUNTIME_DIR: '/run/user/1001',
      DOCKER_HOST: 'unix:///run/user/1001/docker.sock',
      TERM: 'dumb',
      TMPDIR: '/data/runs/r1/tmp',
      COMPOSE_PROJECT_NAME: 'studio-run-0b8e5c2d1f3a',
    });
  });

  it.each([
    'unix:///var/run/docker.sock',
    'unix:///run/docker.sock',
    'unix:///var/run/docker.sock/',
  ])("never hands over the system Docker daemon's socket: %s", (socket) => {
    const env = claudeEnvironment({ base: { ...WORKER_ENV, DOCKER_HOST: socket } });
    expect(env).not.toHaveProperty('DOCKER_HOST');
  });

  it('leaves out what the worker does not have', () => {
    expect(claudeEnvironment({ base: { PATH: '/usr/bin' } })).toEqual({
      PATH: '/usr/bin',
      TERM: 'dumb',
    });
  });
});

describe('the supported CLI versions (>=2.1.325 <2.2.0)', () => {
  it.each(['2.1.325 (Claude Code)', '2.1.325', '2.1.400 (Claude Code)\n', '2.1.9999'])(
    'accepts %j',
    (output) => {
      expect(checkClaudeVersion(output).ok).toBe(true);
    },
  );

  it.each([
    ['2.1.324 (Claude Code)', 'Claude Code 2.1.324 is not a supported version'],
    ['2.1.259 (Claude Code)', 'Claude Code 2.1.259 is not a supported version'],
    ['2.2.0 (Claude Code)', 'Claude Code 2.2.0 is not a supported version'],
    ['3.0.1', 'Claude Code 3.0.1 is not a supported version'],
    ['', 'did not report a version'],
    ['claude: command not found', 'did not report a version'],
  ])('refuses %j with a clear reason', (output, reason) => {
    const check = checkClaudeVersion(output);
    expect(check.ok).toBe(false);
    expect(!check.ok && check.reason).toContain(reason);
    expect(!check.ok && check.reason).toContain('>=2.1.325 <2.2.0');
  });
});
