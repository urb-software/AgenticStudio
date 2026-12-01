import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ClaudeStream, type ProcessEnd } from '../claude-code/stream.js';
import { CodexStream, type ResultSource } from '../codex/stream.js';

// The Token usage of a Run step, read from the CLI's own output of the step: the recorded streams
// of each Provider. Figures are always the step's own, never summed with another step's.

const ok: ProcessEnd = { exitCode: 0, spawnFailed: false };
const claudeLines = (name: string) =>
  readFileSync(new URL(`./fixtures/claude-recordings/${name}.ndjson`, import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line !== '');
const codexText = (name: string) =>
  readFileSync(new URL(`./fixtures/codex-recordings/${name}.jsonl`, import.meta.url), 'utf8');

function claude(name: string, requestedModel?: string, end: ProcessEnd = ok, resumed = false) {
  const stream = new ClaudeStream(undefined, requestedModel, resumed);
  for (const line of claudeLines(name)) stream.accept(line);
  return stream.finish(end);
}

function codex(name: string, requestedModel?: string, resumed?: string) {
  const stream = new CodexStream(resumed, undefined, requestedModel);
  const lines = codexText(name).split('\n');
  for (const line of lines) stream.accept(line);
  const message = lines
    .flatMap((line) => {
      try {
        const event = JSON.parse(line) as { item?: { type?: string; text?: string } };
        return event.item?.type === 'agent_message' && event.item.text ? [event.item.text] : [];
      } catch {
        return [];
      }
    })
    .at(-1);
  const source: ResultSource =
    resumed === undefined ? { kind: 'file', text: message } : { kind: 'last-message' };
  return stream.finish(ok, source);
}

const usageOf = (outcome: { result?: { usage?: unknown } } | { error: Error }) =>
  'result' in outcome ? outcome.result?.usage : 'no result';

describe('Claude Code: the Token usage of a Run step', () => {
  it('reads the model, the four counts and the CLI cost from the result of the step', () => {
    expect(usageOf(claude('success'))).toEqual({
      model: 'claude-model',
      inputTokens: 120,
      outputTokens: 80,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reportedCostUsd: 0.0123,
    });
  });

  it('reports the main model and sums the tokens of every model the step used', () => {
    expect(usageOf(claude('usage-models'))).toEqual({
      model: 'claude-sonnet-5-5',
      inputTokens: 150,
      outputTokens: 90,
      cacheReadTokens: 900,
      cacheWriteTokens: 40,
      reportedCostUsd: 0.0345,
    });
  });

  it('reports no cost when the CLI reports none, so the price table decides', () => {
    expect(usageOf(claude('usage-no-cost'))).toEqual({
      model: 'claude-sonnet-5-5',
      inputTokens: 120,
      outputTokens: 80,
      cacheReadTokens: 500,
      cacheWriteTokens: 0,
    });
  });

  it('keeps the CLI cost for a step that started its session', () => {
    expect(usageOf(claude('resume-usage'))).toMatchObject({ reportedCostUsd: 0.0061 });
  });

  it("takes a resumed step's tokens from its own result and leaves the CLI cost to the table", () => {
    // `total_cost_usd` and `modelUsage` may carry the session's earlier steps on a resume.
    expect(usageOf(claude('resume-usage', undefined, ok, true))).toEqual({
      model: 'claude-sonnet-5-5',
      inputTokens: 40,
      outputTokens: 25,
      cacheReadTokens: 1500,
      cacheWriteTokens: 0,
    });
  });

  it('takes the model with the most output from the model usage, and the tokens from the usage', () => {
    expect(usageOf(claude('usage-models'))).toMatchObject({ model: 'claude-sonnet-5-5' });
  });

  it('never adds the per-message usage of the stream to the result figures', () => {
    expect(usageOf(claude('success'))).toMatchObject({ inputTokens: 120, outputTokens: 80 });
  });

  it('has no usage when the result carries none', () => {
    expect(usageOf(claude('usage-absent'))).toBeUndefined();
  });

  it('has no usage, and still ends the step, when a figure is not a valid count', () => {
    const outcome = claude('usage-invalid');

    expect('result' in outcome).toBe(true);
    expect(usageOf(outcome)).toBeUndefined();
  });

  it('falls back to the model the step was asked for when the stream names none', () => {
    const stream = new ClaudeStream(undefined, 'sonnet');
    for (const line of claudeLines('usage-absent')) {
      stream.accept(
        line
          .replaceAll('"model":"claude-model"', '"model":""')
          .replace(
            '"result":"Done."',
            '"result":"Done.","usage":{"input_tokens":1,"output_tokens":2}',
          ),
      );
    }
    const outcome = stream.finish(ok);

    expect(usageOf(outcome)).toMatchObject({ model: 'sonnet', inputTokens: 1, outputTokens: 2 });
  });

  it('records no figures for a step that ended without a result (stopped, failed or limited)', () => {
    for (const name of ['error', 'usage-limit', 'invalid-result']) {
      const outcome = claude(name);
      expect('result' in outcome).toBe(false);
    }
    expect('error' in claude('success', undefined, { exitCode: null, spawnFailed: false })).toBe(
      true,
    );
  });
});

describe('Codex: the Token usage of a Run step', () => {
  // Upstream, `turn.completed.usage` is the thread's total, seeded from the rollout on resume.
  it('splits the cached input out of the input, marks the total as the session, no cost', () => {
    expect(usageOf(codex('usage-cached', 'gpt-6.2-sol'))).toEqual({
      model: 'gpt-6.2-sol',
      inputTokens: 500,
      outputTokens: 120,
      cacheReadTokens: 1500,
      cacheWriteTokens: 0,
      scope: 'session',
    });
  });

  it('reads a first step of the recorded stream', () => {
    expect(usageOf(codex('success', 'gpt-6-luna'))).toEqual({
      model: 'gpt-6-luna',
      inputTokens: 1200,
      outputTokens: 300,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      scope: 'session',
    });
  });

  it("reports a resumed step's running total of the session, not the turn's own", () => {
    expect(usageOf(codex('usage-resume', 'gpt-6.2-sol', 'thread-1'))).toEqual({
      model: 'gpt-6.2-sol',
      inputTokens: 50,
      outputTokens: 30,
      cacheReadTokens: 400,
      cacheWriteTokens: 0,
      scope: 'session',
    });
  });

  it('reports the model the step was asked for, `default` included', () => {
    expect(usageOf(codex('success', 'default'))).toMatchObject({
      model: 'default',
      scope: 'session',
    });
    expect(usageOf(codex('success'))).toMatchObject({ model: 'unknown' });
  });

  it('has no usage, and still ends the step, when a figure is not a valid count', () => {
    const outcome = codex('usage-invalid', 'gpt-6.2-sol');

    expect('result' in outcome).toBe(true);
    expect(usageOf(outcome)).toBeUndefined();
  });

  it('records no figures for a step that failed or ended on the usage limit', () => {
    for (const name of ['turn-failed', 'usage-limit', 'invalid-result']) {
      expect('result' in codex(name, 'gpt-6.2-sol')).toBe(false);
    }
  });

  it('refuses a usage the agent wrote into its own result', () => {
    const line =
      '{"type":"item.completed","item":{"id":"i","type":"agent_message","text":"{\\"outcome\\":\\"done\\",\\"summary\\":\\"x\\",\\"usage\\":{\\"model\\":\\"m\\",\\"inputTokens\\":1,\\"outputTokens\\":1,\\"cacheReadTokens\\":0,\\"cacheWriteTokens\\":0}}"}}';
    const stream = new CodexStream(undefined, undefined, 'gpt-6.2-sol');
    stream.accept(line);
    stream.accept('{"type":"turn.completed","usage":{"input_tokens":5,"output_tokens":6}}');

    const outcome = stream.finish(ok, { kind: 'last-message' });

    expect('error' in outcome).toBe(true);
  });
});
