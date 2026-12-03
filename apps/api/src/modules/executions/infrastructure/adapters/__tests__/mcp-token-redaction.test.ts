import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRunDiffRepository } from '../../../domain/repositories/__tests__/in-memory-run-diff-repository.js';
import { InMemoryRunRepository } from '../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { REDACTED } from '../../../domain/value-objects/log-redaction.js';
import { CombinedRunSecretValues } from '../combined-run-secret-values.js';
import { EnvironmentFileSecretValues } from '../environment-file-secret-values.js';
import { McpTokenSecretValues } from '../mcp-token-secret-values.js';
import { AppendRunEventsHandler } from '../../../application/features/append-run-events/handler.js';
import { GetRunDiffFileHandler } from '../../../application/features/get-run-diff-file/handler.js';
import { ReportRunDiffHandler } from '../../../application/features/report-run-diff/handler.js';
import { ReportRunStepHandler } from '../../../application/features/report-run-step/handler.js';
import { InMemoryRunLog } from '../../../application/ports/__tests__/in-memory-run-log.js';
import { InMemorySecretStore } from '../../../application/ports/__tests__/in-memory-secret-store.js';
import { SEQUENTIAL_PLANS } from '../../../application/ports/__tests__/fake-workflow-plans.js';
import { RUN_MCP_TOKENS_SECRET_OWNER } from '../../../application/ports/environment-file-snapshots.js';
import { inMemoryExecutions } from '../../../application/__tests__/in-memory-executions.js';

// The tokens of a Run's MCP servers are known values wherever the Environment file's values are:
// the Run log, the Run's diffs and the results of Run steps. Test values only.

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-12-03T12:00:00.000Z');
const TOKEN = 'fake-token-1';

describe('the tokens of the MCP servers in what a Run stores', () => {
  let runs: InMemoryRunRepository;
  let log: InMemoryRunLog;
  let diffs: InMemoryRunDiffRepository;
  let runId: string;
  let append: AppendRunEventsHandler;
  let reportDiff: ReportRunDiffHandler;
  let reportStep: ReportRunStepHandler;

  beforeEach(async () => {
    runs = new InMemoryRunRepository();
    log = new InMemoryRunLog(runs);
    const executions = inMemoryExecutions(runs);
    diffs = executions.diffs;
    const secrets = new InMemorySecretStore();
    const values = new CombinedRunSecretValues([
      new EnvironmentFileSecretValues(runs, secrets),
      new McpTokenSecretValues(runs, secrets),
    ]);
    await runs.start({
      projectId: PROJECT,
      provider: 'claude_code',
      task: 'x',
      startCommit: 'a'.repeat(40),
      remoteUrl: 'https://git.example.test/a.git',
      integrationBranch: 'dev',
      limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
    });
    runId = (await runs.claimNext(WORKER, T0))!.id;
    const ref = await secrets.put(JSON.stringify({ docs: TOKEN }), {
      owner: RUN_MCP_TOKENS_SECRET_OWNER,
    });
    await runs.change(runId, (run) =>
      run.recordMcpServers(
        WORKER,
        [{ name: 'docs', url: 'https://docs.example.com/mcp', token: TOKEN }],
        ref,
      ),
    );
    append = new AppendRunEventsHandler(
      runs,
      log,
      values,
      { maxBytes: 100_000, keepAliveMs: 15_000, streamsPerSession: 5, streamsTotal: 50 },
      { notify: () => undefined, subscribe: () => () => undefined },
    );
    reportDiff = new ReportRunDiffHandler(runs, executions.transactions, values, {
      now: () => T0,
    });
    reportStep = new ReportRunStepHandler(runs, { now: () => T0 }, values, SEQUENTIAL_PLANS);
  });

  it('is stored redacted in a log line', async () => {
    await append.execute({
      runId,
      workerId: WORKER,
      events: [
        {
          seq: 1,
          at: '2026-12-03T12:00:01.000Z',
          stepIndex: 1,
          kind: 'output',
          text: `the server answered 401 to ${TOKEN}`,
        },
      ],
    });

    const [event] = log.events.get(runId)!;
    expect(event!.text).toBe(`the server answered 401 to ${REDACTED}`);
  });

  it('is stored redacted in a diff', async () => {
    const patch = `diff --git a/a.ts b/a.ts\n@@ -1 +1 @@\n-a\n+const t = '${TOKEN}';\n`;
    const base = 'a'.repeat(40);
    await reportDiff.execute({
      runId,
      workerId: WORKER,
      diffs: {
        run: {
          baseCommit: base,
          includesUnpushed: true,
          truncated: false,
          files: [{ path: 'a.ts', status: 'modified', additions: 1, deletions: 1, patch }],
        },
        last: {
          baseCommit: base,
          includesUnpushed: true,
          truncated: false,
          files: [{ path: 'a.ts', status: 'modified', additions: 1, deletions: 1, patch }],
        },
        state: {
          resultTree: 'b'.repeat(40),
          resultCommit: 'c'.repeat(40),
          previousTree: 'd'.repeat(40),
          previousCommit: base,
        },
      },
    });

    for (const scope of ['run', 'last'] as const) {
      const file = await new GetRunDiffFileHandler(runs, diffs).execute({
        runId,
        scope,
        path: 'a.ts',
      });
      expect(JSON.stringify(file)).not.toContain(TOKEN);
      expect(JSON.stringify(file)).toContain(REDACTED);
    }
  });

  it('is stored redacted in the result of a Run step', async () => {
    await runs.transitionClaimed({
      runId,
      workerId: WORKER,
      from: 'preparing',
      to: 'running',
      failure: null,
      cancelRequested: false,
      now: T0,
    });

    await reportStep.execute({
      runId,
      workerId: WORKER,
      kind: 'start',
      result: { outcome: 'done', summary: `Called the server with ${TOKEN}.` },
      workingCopy: { runBranch: 'agent/x-r0', commits: [], hasUncommittedChanges: false },
    });

    expect(JSON.stringify(runs.steps)).not.toContain(TOKEN);
    expect(JSON.stringify(runs.steps)).toContain(REDACTED);
  });
});
