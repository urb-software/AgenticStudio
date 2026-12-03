import { runnerEventSchema, type RunnerEvent } from '@agentic-studio/contracts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CodexStream, type ResultSource } from '../codex/stream.js';
import { AgentFailedError, UsageLimitError } from '../runner.js';

// The Codex `exec --json` stream of one step mapped to Run events and the step's end.

const THREAD = '0199a8f2-6c1e-7d43-9b2a-5e8f1c3d7a90';
const recording = (name: string) =>
  readFileSync(new URL(`./fixtures/codex-recordings/${name}.jsonl`, import.meta.url), 'utf8');

/** The last agent message of a recording: what `--output-last-message` holds. */
function lastMessage(name: string): string | undefined {
  return recording(name)
    .split('\n')
    .flatMap((line) => {
      try {
        const event = JSON.parse(line) as { item?: { type?: string; text?: string } };
        return event.item?.type === 'agent_message' && event.item.text ? [event.item.text] : [];
      } catch {
        return [];
      }
    })
    .at(-1);
}

function replay(name: string) {
  const stream = new CodexStream();
  const events: RunnerEvent[] = [];
  for (const line of recording(name).split('\n')) events.push(...stream.accept(line));
  return { stream, events };
}

const file = (name: string): ResultSource => ({ kind: 'file', text: lastMessage(name) });
const ok = { exitCode: 0, spawnFailed: false };

describe('the Codex stream', () => {
  it('maps commands, their output, file changes, messages and error items; skips reasoning', () => {
    const { stream, events } = replay('success');

    expect(stream.sessionRef).toBe(THREAD);
    expect(events).toEqual([
      { type: 'command', text: "/bin/bash -lc 'npm test -- --run'" },
      { type: 'output', text: 'Tests  3 passed (3)\n' },
      { type: 'notice', text: 'Files changed: add src/health.ts.' },
      {
        type: 'notice',
        text: 'Codex notice: Codex is ignoring 1 unrecognized configuration setting.',
      },
      { type: 'message', text: expect.stringContaining('"outcome":"done"') },
    ]);
    for (const event of events) expect(runnerEventSchema.safeParse(event).success).toBe(true);
  });

  it('ends a first step with the result file, validated, and the session from the stream', () => {
    const { stream } = replay('success');

    expect(stream.finish(ok, file('success'))).toEqual({
      result: {
        outcome: 'done',
        summary: 'Added a health check endpoint.',
        pullRequest: { title: 'Add a health check', body: 'Assumption: GET /health.' },
        checks: [{ name: 'npm test', result: 'passed' }],
        sessionRef: THREAD,
        usage: {
          model: 'unknown',
          inputTokens: 1200,
          outputTokens: 300,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          scope: 'session',
        },
      },
      events: [],
    });
  });

  it("ends a question with the agent's question and the session to resume", () => {
    const { stream } = replay('question');

    const outcome = stream.finish(ok, file('question'));

    expect(outcome).toMatchObject({
      result: {
        outcome: 'needs_input',
        question: { text: 'Which store should I use?', recommendation: 'PostgreSQL' },
        sessionRef: THREAD,
      },
    });
  });

  it('ends a resumed step with its last agent message, validated', () => {
    const { stream } = replay('resume');

    expect(stream.finish(ok, { kind: 'last-message' })).toEqual({
      result: {
        outcome: 'done',
        summary: 'Added the store on PostgreSQL.',
        sessionRef: THREAD,
        usage: {
          model: 'unknown',
          inputTokens: 100,
          outputTokens: 60,
          cacheReadTokens: 800,
          cacheWriteTokens: 0,
          scope: 'session',
        },
      },
      events: [],
    });
  });

  it('fails without a valid structured result and logs the final text', () => {
    const { stream } = replay('invalid-result');

    const outcome = stream.finish(ok, { kind: 'last-message' });

    expect('error' in outcome && outcome.error).toBeInstanceOf(AgentFailedError);
    expect(outcome.events).toEqual([
      { type: 'notice', text: "Codex's final text follows (its structured result was not valid)." },
      { type: 'message', text: 'All done, the health check is in place.' },
    ]);
  });

  it('fails a first step whose result file is missing', () => {
    const { stream } = replay('success');

    const outcome = stream.finish(ok, { kind: 'file', text: undefined });

    expect('error' in outcome && outcome.error.message).toBe(
      'Codex ended without a valid structured result. Its final text is in the log.',
    );
  });

  it('refuses a result with fields outside the agent result, or a session the agent wrote', () => {
    const { stream } = replay('success');
    const text = JSON.stringify({ outcome: 'done', summary: 's', sessionRef: 'not-from-agent' });

    expect('error' in stream.finish(ok, { kind: 'file', text })).toBe(true);
  });

  it('fails a failed turn with its reason', () => {
    const { stream, events } = replay('turn-failed');

    const outcome = stream.finish({ exitCode: 1, spawnFailed: false }, file('turn-failed'));

    expect('error' in outcome && outcome.error).toBeInstanceOf(AgentFailedError);
    expect('error' in outcome && outcome.error.message).toBe(
      'Codex ended with an error: stream disconnected before completion',
    );
    expect(events.at(-1)).toEqual({
      type: 'notice',
      text: 'Codex reported a failure: stream disconnected before completion',
    });
  });

  it("detects the usage limit from the CLI's own failure, keeping the session", () => {
    const { stream } = replay('usage-limit');

    const outcome = stream.finish({ exitCode: 1, spawnFailed: false }, file('usage-limit'));

    expect('error' in outcome && outcome.error).toBeInstanceOf(UsageLimitError);
    expect('error' in outcome && (outcome.error as UsageLimitError).sessionRef).toBe(THREAD);
  });

  it("never takes a usage limit from the agent's own messages", () => {
    const stream = new CodexStream();
    stream.accept(JSON.stringify({ type: 'thread.started', thread_id: THREAD }));
    stream.accept(
      JSON.stringify({
        type: 'item.completed',
        item: { type: 'agent_message', text: "You've hit your usage limit." },
      }),
    );
    stream.accept(JSON.stringify({ type: 'turn.completed' }));

    const outcome = stream.finish(ok, { kind: 'last-message' });
    expect('error' in outcome && outcome.error).toBeInstanceOf(AgentFailedError);
  });

  it('keeps an error event the turn recovered from as a notice', () => {
    const { stream, events } = replay('recovered-error');

    expect(events[0]).toEqual({
      type: 'notice',
      text: 'Codex reported a failure: Reconnecting... 1/5',
    });
    expect(stream.finish(ok, file('recovered-error'))).toMatchObject({
      result: { outcome: 'done', summary: 'Done after a reconnect.' },
    });
  });

  it('keeps the resumed session when a resumed stream reports none', () => {
    const limited = new CodexStream('session-77');
    limited.accept(
      JSON.stringify({ type: 'turn.failed', error: { message: "You've hit your usage limit." } }),
    );
    const outcome = limited.finish({ exitCode: 1, spawnFailed: false }, { kind: 'last-message' });
    expect('error' in outcome && (outcome.error as UsageLimitError).sessionRef).toBe('session-77');

    const done = new CodexStream('session-77');
    done.accept(
      JSON.stringify({
        type: 'item.completed',
        item: { type: 'agent_message', text: '{"outcome":"done","summary":"s"}' },
      }),
    );
    done.accept(JSON.stringify({ type: 'turn.completed' }));
    expect(done.finish(ok, { kind: 'last-message' })).toMatchObject({
      result: { sessionRef: 'session-77' },
    });
  });

  it('ignores unknown events, item types and lines that are not JSON', () => {
    const { stream, events } = replay('unknown-events');

    expect(events).toEqual([
      { type: 'message', text: '{"outcome":"done","summary":"Nothing to change."}' },
    ]);
    expect(stream.finish(ok, file('unknown-events'))).toMatchObject({
      result: { outcome: 'done' },
    });
  });

  describe('MCP servers', () => {
    const SERVERS = ['docs', 'wiki', 'notes', 'absent'];
    const named = (name: string) => {
      const stream = new CodexStream(undefined, undefined, undefined, SERVERS);
      const events: RunnerEvent[] = [];
      for (const line of recording(name).split('\n')) events.push(...stream.accept(line));
      return { stream, events };
    };

    it('logs a tool call once, with the server and the tool only, not read as a command', () => {
      const { events } = named('mcp-connected');

      expect(events.filter((event) => event.text.includes('docs'))).toEqual([
        { type: 'output', text: 'MCP docs · search' },
      ]);
      expect(JSON.stringify(events)).not.toContain('SECRET-ARGUMENT');
      expect(events.some((event) => event.type === 'command')).toBe(false);
      expect(events.every((event) => !event.text.startsWith('$'))).toBe(true);
      for (const event of events) expect(runnerEventSchema.safeParse(event).success).toBe(true);
    });

    it('logs a call whose start was not seen, and leaves an update alone', () => {
      const stream = new CodexStream(undefined, undefined, undefined, SERVERS);
      const call = { id: 'c', type: 'mcp_tool_call', server: 'wiki', tool: 'get_page' };
      const accept = (type: string) => stream.accept(JSON.stringify({ type, item: call }));

      expect(accept('item.updated')).toEqual([]);
      expect(accept('item.completed')).toEqual([{ type: 'output', text: 'MCP wiki · get_page' }]);
      expect(accept('item.completed')).toEqual([]);
    });

    it('skips a call whose server or tool is not a name a server and a tool can have', () => {
      const stream = new CodexStream(undefined, undefined, undefined, SERVERS);
      for (const item of [
        { id: '1', type: 'mcp_tool_call', server: 'Evil Server', tool: 'x' },
        { id: '2', type: 'mcp_tool_call', server: 'docs', tool: 'a b\nc' },
        { id: '3', type: 'mcp_tool_call', tool: 'x' },
      ]) {
        expect(stream.accept(JSON.stringify({ type: 'item.started', item }))).toEqual([]);
      }
    });

    it('reports a server whose tool call succeeded as connected, with the result', () => {
      const { stream } = named('mcp-connected');

      expect(stream.mcpServers).toEqual([{ name: 'docs', status: 'connected' }]);
      expect(stream.finish(ok, file('mcp-connected'))).toMatchObject({
        result: { outcome: 'done', mcpServers: [{ name: 'docs', status: 'connected' }] },
      });
    });

    it('reports a server that failed to start or to answer as failed, one the call failed otherwise as not known', () => {
      const { stream } = named('mcp-unreachable');

      expect(stream.mcpServers).toEqual([
        { name: 'docs', status: 'failed' },
        { name: 'wiki', status: 'failed' },
      ]);
      expect(stream.finish(ok, file('mcp-unreachable'))).toMatchObject({
        result: { outcome: 'done' },
      });
    });

    it('does not fail the step for a server that did not answer', () => {
      const { stream } = named('mcp-unreachable');
      const outcome = stream.finish(ok, file('mcp-unreachable'));

      expect('result' in outcome).toBe(true);
    });

    it('reports a server that was never called as not known: nothing is said of it', () => {
      const { stream } = named('success');

      expect(stream.mcpServers).toEqual([]);
      expect(stream.finish(ok, file('success'))).not.toHaveProperty('result.mcpServers');
    });

    it('reports only the names of the claim, never one the CLI or the agent made up', () => {
      const stream = new CodexStream(undefined, undefined, undefined, ['docs']);
      const call = (server: string) =>
        stream.accept(
          JSON.stringify({
            type: 'item.completed',
            item: { id: server, type: 'mcp_tool_call', server, tool: 't', status: 'completed' },
          }),
        );
      call('other');
      stream.accept(
        JSON.stringify({ type: 'error', message: 'MCP client for `other` failed to start: x' }),
      );
      call('docs');

      expect(stream.mcpServers).toEqual([{ name: 'docs', status: 'connected' }]);
    });

    it('reports nothing when the claim has no servers', () => {
      const { stream } = replay('mcp-connected');

      expect(stream.mcpServers).toEqual([]);
      expect(stream.finish(ok, file('mcp-connected'))).not.toHaveProperty('result.mcpServers');
    });

    it('keeps a server that answered as connected, whatever a later call said', () => {
      const stream = new CodexStream(undefined, undefined, undefined, ['docs']);
      const item = (id: string, status: string, error?: string) =>
        stream.accept(
          JSON.stringify({
            type: 'item.completed',
            item: { id, type: 'mcp_tool_call', server: 'docs', tool: 't', status, error },
          }),
        );
      item('a', 'completed');
      item('b', 'failed', { message: 'connection reset' } as unknown as string);

      expect(stream.mcpServers).toEqual([{ name: 'docs', status: 'connected' }]);
    });

    describe('what a failure text says', () => {
      const failedCall = (error: string) => {
        const stream = new CodexStream(undefined, undefined, undefined, ['docs']);
        stream.accept(
          JSON.stringify({
            type: 'item.completed',
            item: {
              id: 'a',
              type: 'mcp_tool_call',
              server: 'docs',
              tool: 't',
              status: 'failed',
              error: { message: error },
            },
          }),
        );
        return stream.mcpServers;
      };
      const failedStart = (reason: string) => {
        const stream = new CodexStream(undefined, undefined, undefined, ['docs']);
        stream.accept(
          JSON.stringify({
            type: 'error',
            message: `MCP client for \`docs\` failed to start: ${reason}`,
          }),
        );
        return stream.mcpServers;
      };

      it('does not take a tool that timed out for a server that is unreachable', () => {
        expect(failedCall('tool call timed out after 60s')).toEqual([]);
        expect(failedCall('timed out waiting for the tool')).toEqual([]);
      });

      it('still takes a connection that timed out for a server that is unreachable', () => {
        expect(failedCall('connection timed out')).toEqual([{ name: 'docs', status: 'failed' }]);
        expect(failedCall('error sending request: operation timed out')).toEqual([
          { name: 'docs', status: 'failed' },
        ]);
      });

      it('does not take a login address in a URL for a server that wants a sign-in', () => {
        expect(failedStart('GET https://docs.example.com/login returned 502')).toEqual([
          { name: 'docs', status: 'failed' },
        ]);
        expect(failedStart('redirected to https://sso.example.com/auth/login?next=x')).toEqual([
          { name: 'docs', status: 'failed' },
        ]);
      });

      it.each([
        'the server returned 401 Unauthorized',
        'please log in',
        'login required',
        'authentication failed',
        'needs auth',
      ])('takes "%s" for a server that wants a sign-in', (reason) => {
        expect(failedStart(reason)).toEqual([{ name: 'docs', status: 'needs_auth' }]);
      });
    });

    it('still has what the CLI stated when the step fails for another reason', () => {
      const stream = new CodexStream(undefined, undefined, undefined, ['docs', 'wiki']);
      for (const line of recording('mcp-unreachable').split('\n')) {
        if (!line.includes('turn.completed')) stream.accept(line);
      }
      const outcome = stream.finish({ exitCode: 1, spawnFailed: false }, { kind: 'last-message' });

      expect('error' in outcome).toBe(true);
      expect(stream.mcpServers).toEqual([
        { name: 'docs', status: 'failed' },
        { name: 'wiki', status: 'failed' },
      ]);
    });
  });

  it('logs a command once, also when only its completion is seen', () => {
    const stream = new CodexStream();
    const events = [
      ...stream.accept(
        JSON.stringify({
          type: 'item.completed',
          item: { id: 'i', type: 'command_execution', command: 'ls', aggregated_output: 'a\n' },
        }),
      ),
    ];
    expect(events).toEqual([
      { type: 'command', text: 'ls' },
      { type: 'output', text: 'a\n' },
    ]);
  });

  it('fails a non-zero exit, a turn that never completed and a CLI that did not start', () => {
    const done = replay('success').stream;
    expect(done.finish({ exitCode: 3, spawnFailed: false }, file('success'))).toMatchObject({
      error: { message: 'Codex exited with code 3.' },
    });
    const partial = new CodexStream();
    partial.accept(JSON.stringify({ type: 'thread.started', thread_id: THREAD }));
    expect(partial.finish(ok, { kind: 'last-message' })).toMatchObject({
      error: { message: 'Codex exited with code 0 without completing its turn.' },
    });
    expect(
      new CodexStream().finish({ exitCode: null, spawnFailed: true }, { kind: 'last-message' }),
    ).toMatchObject({ error: { message: 'Codex could not be started on the agent worker.' } });
  });
});
