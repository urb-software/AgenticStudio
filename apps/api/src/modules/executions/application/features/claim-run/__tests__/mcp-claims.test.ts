import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { InMemoryRunDiffRepository } from '../../../../domain/repositories/__tests__/in-memory-run-diff-repository.js';
import { InMemoryRunLog } from '../../../ports/__tests__/in-memory-run-log.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { FakeProjectDirectory } from '../../../ports/__tests__/fake-project-directory.js';
import { FakeProjectMcpServers } from '../../../ports/__tests__/fake-project-mcp-servers.js';
import { SEQUENTIAL_PLANS } from '../../../ports/__tests__/fake-workflow-plans.js';
import {
  phaseAgent,
  WORKFLOW_RECORD,
} from '../../../../domain/entities/__tests__/workflow-run-fixtures.js';
import { InMemoryEnvironmentFileSnapshots } from '../../../ports/__tests__/in-memory-environment-file-snapshots.js';
import { RUN_MCP_TOKENS_SECRET_OWNER } from '../../../ports/environment-file-snapshots.js';
import { ClaimRunHandler } from '../handler.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const OTHER_PROJECT = '4a3c9d2f-5e6b-4c7d-8e9f-0a1b2c3d4e5f';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');
const DOCS = { name: 'docs', url: 'https://docs.example.com/mcp' };
const WIKI = { name: 'wiki', url: 'https://wiki.example.com/mcp' };

describe('the MCP servers a claim carries', () => {
  let runs: InMemoryRunRepository;
  let servers: FakeProjectMcpServers;
  let secrets: InMemorySecretStore;
  let handler: ClaimRunHandler;

  const queue = (projectId = PROJECT) =>
    runs.start({
      projectId,
      provider: 'claude_code',
      task: 'Add a health check',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      integrationBranch: 'dev',
      limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
    });

  beforeEach(() => {
    runs = new InMemoryRunRepository();
    servers = new FakeProjectMcpServers();
    secrets = new InMemorySecretStore();
    handler = new ClaimRunHandler(
      new FakeProjectDirectory(),
      runs,
      new InMemoryRunLog(runs),
      { now: () => T0 },
      { seconds: 60 },
      { forProject: () => Promise.resolve(null) },
      secrets,
      new InMemoryEnvironmentFileSnapshots(runs, secrets),
      new InMemoryRunDiffRepository(),
      {
        describe: () => Promise.resolve({ status: 'found', skills: [] }),
        files: () => Promise.reject(new Error('not used')),
      },
      SEQUENTIAL_PLANS,
      servers,
    );
  });

  /** The first part is done, so the Run can be followed up or answered. */
  async function finishFirstPart(runId: string, question = false) {
    await runs.transitionClaimed({
      runId,
      workerId: WORKER,
      from: 'preparing',
      to: 'running',
      failure: null,
      cancelRequested: false,
      now: T0,
    });
    await runs.appendStep(
      runId,
      WORKER,
      {
        kind: 'start',
        result: {},
        sessionRef: 'session-1',
        ...(question ? { question: { text: 'Which one?' } } : {}),
      },
      { runBranch: 'agent/x-r0b8e5c2d', commits: [], hasUncommittedChanges: false },
      [],
      T0,
    );
    await runs.transitionClaimed({
      runId,
      workerId: WORKER,
      from: 'running',
      to: question ? 'waiting_for_operator' : 'succeeded',
      failure: null,
      ...(question ? {} : { delivery: { outcome: 'none' as const } }),
      cancelRequested: false,
      now: T0,
    });
  }

  it("hands a new Run the Project's servers, by name, and records them on the Run", async () => {
    servers.byProject.set(PROJECT, [WIKI, DOCS]);
    const queued = await queue();

    const claimed = await handler.execute({ workerId: WORKER });

    expect(claimed?.mcpServers).toEqual([DOCS, WIKI]);
    expect((await runs.findById(queued.id))!.mcpServers.toData()).toEqual([
      { ...DOCS, reachable: null },
      { ...WIKI, reachable: null },
    ]);
  });

  it('hands an empty list to a Run of a Project without servers', async () => {
    await queue();

    expect((await handler.execute({ workerId: WORKER }))?.mcpServers).toEqual([]);
  });

  it('never hands the servers of another Project to a Run', async () => {
    servers.byProject.set(OTHER_PROJECT, [DOCS]);
    await queue();

    expect((await handler.execute({ workerId: WORKER }))?.mcpServers).toEqual([]);
  });

  it('takes the servers again at a Follow-up: the new set replaces the old one', async () => {
    servers.byProject.set(PROJECT, [DOCS]);
    const queued = await queue();
    await handler.execute({ workerId: WORKER });
    await finishFirstPart(queued.id);
    await runs.queueFollowUp(queued.id, 'Go on.', T0);
    servers.byProject.set(PROJECT, [WIKI]);

    const claimed = await handler.execute({ workerId: WORKER });

    expect(claimed?.mcpServers).toEqual([WIKI]);
    expect((await runs.findById(queued.id))!.mcpServers.toData()).toEqual([
      { ...WIKI, reachable: null },
    ]);
  });

  it('takes none at a Follow-up when every server was switched off', async () => {
    servers.byProject.set(PROJECT, [DOCS]);
    const queued = await queue();
    await handler.execute({ workerId: WORKER });
    await finishFirstPart(queued.id);
    await runs.queueFollowUp(queued.id, 'Go on.', T0);
    servers.byProject.set(PROJECT, []);

    expect((await handler.execute({ workerId: WORKER }))?.mcpServers).toEqual([]);
  });

  it('keeps the servers it had for an answer, whatever the Project switched on or off since', async () => {
    servers.byProject.set(PROJECT, [DOCS]);
    const queued = await queue();
    await handler.execute({ workerId: WORKER });
    await finishFirstPart(queued.id, true);
    await runs.answer(queued.id, 'The first.', T0);
    servers.byProject.set(PROJECT, [WIKI]);

    const claimed = await handler.execute({ workerId: WORKER });

    expect(claimed).toMatchObject({ id: queued.id, mcpServers: [DOCS] });
    expect((await runs.findById(queued.id))!.mcpServers.toData()).toEqual([
      { ...DOCS, reachable: null },
    ]);
  });

  it('keeps the snapshot of a Run that is working when the Project changes', async () => {
    servers.byProject.set(PROJECT, [DOCS]);
    const queued = await queue();
    await handler.execute({ workerId: WORKER });

    servers.byProject.set(PROJECT, []);

    expect((await runs.findById(queued.id))!.mcpServers.forClaim()).toEqual([DOCS]);
  });

  it('hands the servers to every Phase of a Workflow Run, whichever Provider the Phase uses', async () => {
    servers.byProject.set(PROJECT, [DOCS, WIKI]);
    const queued = await runs.start({
      projectId: PROJECT,
      provider: 'codex',
      agent: phaseAgent('builder'),
      workflow: {
        record: {
          ...WORKFLOW_RECORD,
          items: [
            { id: 'build', kind: 'work', agent: 'builder' },
            { id: 'polish', kind: 'work', agent: 'polisher' },
            { id: 'finish', kind: 'work', agent: 'finisher' },
          ],
        },
        phaseAgents: [
          phaseAgent('builder', 'codex'),
          phaseAgent('polisher', 'claude_code'),
          phaseAgent('finisher', 'codex'),
        ],
      },
      task: 'Add a health check',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      integrationBranch: 'dev',
      limits: { stepMinutes: 60, maxSteps: 3, waitingDays: 14, maxTotalSteps: 20 },
    });
    const claims = [];
    for (let position = 0; position < 3; position++) {
      claims.push(await handler.execute({ workerId: WORKER }));
      if (position === 2) break;
      await runs.change(queued.id, (run) => {
        run.reportState(WORKER, { state: 'running', failure: null }, T0);
        run.reportStep(
          WORKER,
          {
            kind: position === 0 ? 'start' : 'resume',
            index: position + 1,
            result: { outcome: 'done', summary: `Phase ${position + 1} done.` },
            sessionRef: `s-${position}`,
          },
          { runBranch: 'studio/run', commits: [], hasUncommittedChanges: true },
          [],
          T0,
          { kind: 'phase', position: position + 1 },
        );
      });
    }

    expect(claims.map((claim) => claim?.provider)).toEqual(['codex', 'claude_code', 'codex']);
    expect(claims.map((claim) => claim?.phase?.position)).toEqual([0, 1, 2]);
    for (const claim of claims) expect(claim?.mcpServers).toEqual([DOCS, WIKI]);
  });

  it('fails the Run with preparation_failed when the servers cannot be read, handing out nothing', async () => {
    servers.failWith = new Error('The database is unavailable.');
    const queued = await queue();

    expect(await handler.execute({ workerId: WORKER })).toBeNull();
    expect((await runs.findById(queued.id))!).toMatchObject({
      lifecycle: { state: 'failed', failure: { code: 'preparation_failed' } },
    });
  });

  describe('their tokens', () => {
    const DOCS_TOKEN = { ...DOCS, token: 'fake-token-1' };
    const storedTokens = () =>
      [...secrets.owners]
        .filter(([, owner]) => owner === RUN_MCP_TOKENS_SECRET_OWNER)
        .map(([ref]) => ref);

    it('hands the claiming worker the token of a server that has one, and only that one', async () => {
      servers.byProject.set(PROJECT, [WIKI, DOCS_TOKEN]);
      await queue();

      const claimed = await handler.execute({ workerId: WORKER });

      expect(claimed?.mcpServers).toEqual([DOCS_TOKEN, WIKI]);
      expect(Object.keys(claimed!.mcpServers[1]!)).toEqual(['name', 'url']);
    });

    it('keeps the tokens in one secret of the Run, and records only which servers had one', async () => {
      servers.byProject.set(PROJECT, [WIKI, DOCS_TOKEN]);
      const queued = await queue();

      await handler.execute({ workerId: WORKER });

      const refs = storedTokens();
      expect(refs).toHaveLength(1);
      expect(JSON.parse(secrets.values.get(refs[0]!)!)).toEqual({ docs: 'fake-token-1' });
      expect(await runs.findMcpTokensSecret(queued.id)).toBe(refs[0]);
      const run = (await runs.findById(queued.id))!;
      expect(run.mcpServers.toData()).toEqual([
        { ...DOCS, reachable: null, hasToken: true },
        { ...WIKI, reachable: null },
      ]);
      expect(JSON.stringify(run.mcpServers.toData())).not.toContain('fake-token-1');
    });

    it('stores no secret for Runs whose servers have no token', async () => {
      servers.byProject.set(PROJECT, [DOCS, WIKI]);
      const queued = await queue();

      await handler.execute({ workerId: WORKER });

      expect(storedTokens()).toEqual([]);
      expect(await runs.findMcpTokensSecret(queued.id)).toBeNull();
    });

    it('keeps the token for an answer, whatever the Project did with the server since', async () => {
      servers.byProject.set(PROJECT, [DOCS_TOKEN]);
      const queued = await queue();
      await handler.execute({ workerId: WORKER });
      await finishFirstPart(queued.id, true);
      await runs.answer(queued.id, 'The first.', T0);
      servers.byProject.set(PROJECT, [{ ...DOCS, token: 'fake-token-replaced' }]);

      const claimed = await handler.execute({ workerId: WORKER });

      expect(claimed).toMatchObject({ id: queued.id, mcpServers: [DOCS_TOKEN] });
      expect(storedTokens()).toHaveLength(1);
    });

    it('keeps the token for an answer when the server was switched off or removed meanwhile', async () => {
      servers.byProject.set(PROJECT, [DOCS_TOKEN]);
      const queued = await queue();
      await handler.execute({ workerId: WORKER });
      await finishFirstPart(queued.id, true);
      await runs.answer(queued.id, 'The first.', T0);
      servers.byProject.set(PROJECT, []);

      expect((await handler.execute({ workerId: WORKER }))?.mcpServers).toEqual([DOCS_TOKEN]);
    });

    it('takes the tokens again at a Follow-up and deletes the earlier snapshot', async () => {
      servers.byProject.set(PROJECT, [DOCS_TOKEN]);
      const queued = await queue();
      await handler.execute({ workerId: WORKER });
      const [earlier] = storedTokens();
      await finishFirstPart(queued.id);
      await runs.queueFollowUp(queued.id, 'Go on.', T0);
      servers.byProject.set(PROJECT, [{ ...DOCS, token: 'fake-token-replaced' }]);

      const claimed = await handler.execute({ workerId: WORKER });

      expect(claimed?.mcpServers).toEqual([{ ...DOCS, token: 'fake-token-replaced' }]);
      const refs = storedTokens();
      expect(refs).toHaveLength(1);
      expect(refs[0]).not.toBe(earlier);
      expect(secrets.values.has(earlier!)).toBe(false);
      expect(JSON.parse(secrets.values.get(refs[0]!)!)).toEqual({ docs: 'fake-token-replaced' });
    });

    it('deletes the snapshot at a Follow-up that takes no token any more', async () => {
      servers.byProject.set(PROJECT, [DOCS_TOKEN]);
      const queued = await queue();
      await handler.execute({ workerId: WORKER });
      await finishFirstPart(queued.id);
      await runs.queueFollowUp(queued.id, 'Go on.', T0);
      servers.byProject.set(PROJECT, [DOCS]);

      const claimed = await handler.execute({ workerId: WORKER });

      expect(claimed?.mcpServers).toEqual([DOCS]);
      expect(storedTokens()).toEqual([]);
      expect(await runs.findMcpTokensSecret(queued.id)).toBeNull();
      expect((await runs.findById(queued.id))!.mcpServers.hasTokens).toBe(false);
    });

    it('fails the Run, handing out nothing, when the token cannot be stored', async () => {
      servers.byProject.set(PROJECT, [DOCS_TOKEN]);
      const queued = await queue();
      secrets.failWith = new Error('The secret store is unavailable.');

      expect(await handler.execute({ workerId: WORKER })).toBeNull();
      expect((await runs.findById(queued.id))!).toMatchObject({
        lifecycle: { state: 'failed', failure: { code: 'preparation_failed' } },
      });
    });

    it('fails the Run instead of resuming without a token its servers had', async () => {
      servers.byProject.set(PROJECT, [DOCS_TOKEN]);
      const queued = await queue();
      await handler.execute({ workerId: WORKER });
      await finishFirstPart(queued.id, true);
      await runs.answer(queued.id, 'The first.', T0);
      secrets.values.delete((await runs.findMcpTokensSecret(queued.id))!);

      expect(await handler.execute({ workerId: WORKER })).toBeNull();
      expect((await runs.findById(queued.id))!).toMatchObject({
        lifecycle: { state: 'failed', failure: { code: 'preparation_failed' } },
      });
    });
  });
});
