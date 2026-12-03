import { beforeEach, describe, expect, it } from 'vitest';
import type { Run } from '../../../../domain/entities/run.js';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { ReportRunStateHandler, type ReportRunStateInput } from '../handler.js';

const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');
const DOCS = { name: 'docs', url: 'https://docs.example.com/mcp' };
const WIKI = { name: 'wiki', url: 'https://wiki.example.com/mcp' };

describe('ReportRunStateHandler with MCP servers', () => {
  let runs: InMemoryRunRepository;
  let handler: ReportRunStateHandler;
  let run: Run;

  const report = (input: Partial<ReportRunStateInput>) =>
    handler.execute({ runId: run.id, workerId: WORKER, state: 'running', failure: null, ...input });
  const failed = (mcpServers?: ReportRunStateInput['mcpServers']) =>
    report({
      state: 'failed',
      failure: { code: 'agent_failed', detail: 'Claude Code ended with an error.' },
      ...(mcpServers === undefined ? {} : { mcpServers }),
    });
  const reachable = async () =>
    (await runs.findById(run.id))!.mcpServers.toData().map((server) => server.reachable);

  beforeEach(async () => {
    runs = new InMemoryRunRepository();
    handler = new ReportRunStateHandler(
      runs,
      { now: () => T0 },
      { notify: () => undefined, subscribe: () => () => undefined },
      { releaseFor: () => Promise.resolve() },
      { forRun: () => Promise.resolve([]) },
    );
    await runs.start({
      projectId: '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e',
      provider: 'codex',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 50 },
      integrationBranch: 'dev',
    });
    run = (await runs.claimNext(WORKER, T0))!;
    await runs.change(run.id, (preparing) => preparing.recordMcpServers(WORKER, [DOCS, WIKI]));
    await report({ state: 'running' });
  });

  it('keeps what the CLI stated of the servers when the step failed for another reason', async () => {
    await failed([
      { name: 'docs', status: 'failed' },
      { name: 'wiki', status: 'connected' },
    ]);

    expect(await reachable()).toEqual([false, true]);
    expect((await runs.findById(run.id))!.lifecycle).toMatchObject({
      state: 'failed',
      failure: { code: 'agent_failed' },
    });
  });

  it('ignores a name the Run does not have', async () => {
    await failed([{ name: 'intruder', status: 'connected' }]);

    expect(await reachable()).toEqual([null, null]);
  });

  it('leaves what it knew as it was when the failure says nothing of the servers', async () => {
    await report({ state: 'running' });
    await runs.change(run.id, (held) =>
      held.noteMcpServerStatuses([{ name: 'docs', status: 'connected' }]),
    );

    await failed();

    expect(await reachable()).toEqual([true, null]);
  });
});
