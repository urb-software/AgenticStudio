'use client';

import { BanIcon, ChevronRightIcon, ClockIcon, LockIcon } from 'lucide-react';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { Banner } from '@/shared/components/banner';
import { formatDuration } from '@/shared/lib/duration';
import { formatExactTime } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Card, CardContent } from '@/shared/ui/card';
import type { RunOutput } from '../../../../platform/api';
import { useProjectRuns } from '../../api/runs-queries';
import { PROVIDER_LABEL, queuedReason } from '../../components/run-presentation';
import { FINAL_STATES } from '../../components/run-states';
import { RunUsageFacts } from '../../components/run-usage';
import { RunAgentInstructions } from './run-agent-instructions';
import { RunDeliveryNotes } from './run-delivery';
import { RunSkills } from './run-skills';

const STORAGE_KEY = 'studio:run-details-open';

/** The operator's last choice; collapsed when none was made or storage is unavailable. */
function readChoice(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'open';
  } catch {
    return false;
  }
}

const noSubscription = () => () => undefined;

function writeChoice(open: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, open ? 'open' : 'closed');
  } catch {
    // The choice then lasts until the page is left.
  }
}

/** An exact time, or a dash while the Run has not got there. */
function When({ iso }: { iso: string | undefined }) {
  if (!iso) return <span className="text-text-dim">—</span>;
  return (
    <time dateTime={iso} className="tabular-nums">
      {formatExactTime(new Date(iso))}
    </time>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption font-medium text-text-dim">{term}</dt>
      <dd className="m-0 min-w-0 text-body">{children}</dd>
    </div>
  );
}

/**
 * Whether the Run was given its project's Environment file: it is decided when an agent worker
 * claims the Run, so a Run that has not started says so.
 */
function EnvironmentFileFact({ run }: { run: RunOutput }) {
  if (run.environmentFileSupplied) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <LockIcon aria-hidden="true" className="size-3.5 shrink-0 text-text-muted" />
        Environment file supplied
      </span>
    );
  }
  // A Run that ended without ever starting (cancelled while queued, failed at claim) got none.
  if (!run.startedAt && !FINAL_STATES.includes(run.state)) {
    return <span className="text-text-dim">Decided when the run starts</span>;
  }
  return <span className="text-text-dim">None</span>;
}

/** What the Run page says of one MCP server of the Run; never colour alone. */
function reachability(reachable: boolean | null): string {
  if (reachable === null) return 'not known';
  return reachable ? 'reachable' : 'not reachable';
}

/**
 * The MCP servers the Run had when it started or was last followed up, by name, with whether
 * they answered in the last run step and whether they had a token (never the token). A server
 * that did not answer never failed the Run.
 */
function McpServersFact({ run }: { run: RunOutput }) {
  const servers = run.mcpServers ?? [];
  if (servers.length === 0) {
    // The servers are taken when an agent worker claims the Run, like the Environment file.
    if (!run.startedAt && !FINAL_STATES.includes(run.state)) {
      return <span className="text-text-dim">Decided when the run starts</span>;
    }
    return <span className="text-text-dim">None</span>;
  }
  return (
    <>
      <ul aria-label="MCP servers of the run" className="m-0 flex list-none flex-col gap-1 p-0">
        {servers.map((server) => (
          <li key={server.name} className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-mono text-code break-all">{server.name}</span>
            <span className="text-small text-text-muted">{reachability(server.reachable)}</span>
            {server.hasToken ? (
              <span className="text-small text-text-muted">had a token</span>
            ) : null}
          </li>
        ))}
      </ul>
      {servers.some((server) => server.reachable === false) ? (
        <span className="mt-1 block text-small text-text-muted">
          The run went on without the tools of a server that was not reachable.
        </span>
      ) : null}
    </>
  );
}

/**
 * What a Codex Run runs under: the agent worker's sandbox mode (ADR 0002; the only mode it
 * accepts, and each Run step states it in the log) and the accepted risks of the Codex
 * compliance record, which the Run page does not hide.
 */
function CodexFacts() {
  return (
    <>
      <Fact term="Sandbox">
        Codex workspace-write sandbox, network on
        <span className="block text-small text-text-muted">
          Set by the agent worker; each run step states it in the log.
        </span>
      </Fact>
      <Fact term="Accepted risks">
        <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-small">
          <li>Two Codex runs may share one ChatGPT plan login at the same time.</li>
          <li>Codex runs with the plan login may work on public repositories.</li>
        </ul>
      </Fact>
    </>
  );
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The limits in force for the Run, in words. */
function limitsText({
  stepMinutes,
  maxSteps,
  waitingDays,
  maxTotalSteps,
}: RunOutput['limits']): string {
  return [
    `${plural(stepMinutes, 'minute', 'minutes')} per run step`,
    `at most ${plural(maxSteps, 'run step', 'run steps')} per part (first part or Follow-up)`,
    `${plural(maxTotalSteps, 'run step', 'run steps')} in total`,
    `cancelled after ${plural(waitingDays, 'day', 'days')} waiting for you`,
  ].join(' · ');
}

/** The Run step totals: in total, and in the current part. */
function stepsText(run: RunOutput): string {
  const part = run.followUps > 0 ? 'in this Follow-up' : 'in this run';
  return (
    `${run.steps.used} of ${run.limits.maxTotalSteps} in total · ` +
    `${run.steps.usedInPart} of ${run.limits.maxSteps} ${part}`
  );
}

/** Why a queued Run waits; it needs the project's Runs, read (and polled) only while queued. */
function QueuedReason({ run }: { run: RunOutput }) {
  // A Follow-up waits for the agent worker that holds the Working copy, and for a free place
  // under the concurrency limits like any queued Run.
  if (run.messages?.at(-1)?.kind === 'follow_up') {
    return <FollowUpQueuedReason run={run} />;
  }
  // An answered Run waits for the agent worker that holds its Working copy.
  if (run.messages?.at(-1)?.kind === 'answer') {
    return (
      <Banner tone="info" icon={ClockIcon} title="Answer sent.">
        The agent continues the run with your answer when its agent worker picks it up.
      </Banner>
    );
  }
  return <ProjectQueuedReason run={run} />;
}

function FollowUpQueuedReason({ run }: { run: RunOutput }) {
  const { data } = useProjectRuns(run.projectId);
  // A request to bring the Run branch up to date is a Follow-up of its own source.
  const bringUp = run.messages?.at(-1)?.source === 'bring_up_to_date';
  return (
    <Banner tone="info" icon={ClockIcon} title={bringUp ? 'Update requested.' : 'Follow-up sent.'}>
      {bringUp
        ? 'When its agent worker picks the run up, the integration branch is merged into the Run branch and the agent carries on from there.'
        : 'The agent continues the run with your Follow-up when its agent worker picks it up.'}
      {data ? ` ${queuedReason(run, data)}` : null}
    </Banner>
  );
}

function ProjectQueuedReason({ run }: { run: RunOutput }) {
  const { data } = useProjectRuns(run.projectId);
  // Until the project's Runs are known (or if they cannot be read), it still says it waits.
  return (
    <Banner tone="info" icon={ClockIcon} title="Waiting to start.">
      {data ? queuedReason(run, data) : null}
    </Banner>
  );
}

/** How a Run that was stopped ended: who cancelled it and why, or its time limit. */
function Stopped({ run }: { run: RunOutput }) {
  if (run.state === 'cancelled') {
    // A Run cancelled before reasons were recorded has none.
    return (
      <Banner
        tone="info"
        icon={BanIcon}
        title={run.cancellation?.reason || 'The run was cancelled.'}
      />
    );
  }
  if (run.state === 'timed_out') {
    return (
      <Banner
        tone="danger"
        icon={ClockIcon}
        title={`The run step reached its time limit of ${plural(run.limits.stepMinutes, 'minute', 'minutes')} and was stopped.`}
      />
    );
  }
  if (run.cancelRequestedAt && !FINAL_STATES.includes(run.state)) {
    return (
      <Banner tone="info" icon={BanIcon} title="Cancel requested.">
        The agent worker is stopping the run. It ends as cancelled; the working copy is kept.
      </Banner>
    );
  }
  return null;
}

/** Whether a Run uses Codex: its agent, or any Phase's agent for a Workflow Run. */
function usesCodex(run: RunOutput): boolean {
  return run.workflow
    ? (run.phases ?? []).some((phase) => phase.agent.provider === 'codex')
    : run.provider === 'codex';
}

/**
 * The Run's facts, collapsed until opened; the choice is remembered in this browser. A Workflow
 * Run names its Workflow and commit, never one agent, Provider or model.
 */
export function RunDetails({ run }: { run: RunOutput }) {
  // The server snapshot is collapsed, so the first render is the same as the server's.
  const stored = useSyncExternalStore(noSubscription, readChoice, () => false);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? stored;
  const duration =
    run.startedAt && run.finishedAt
      ? formatDuration(Date.parse(run.finishedAt) - Date.parse(run.startedAt))
      : undefined;
  return (
    <Card aria-labelledby="run-facts-title" data-slot="run-details">
      <details open={open}>
        <summary
          // The state is kept in React so the choice can be remembered.
          onClick={(event) => {
            event.preventDefault();
            writeChoice(!open);
            setChosen(!open);
          }}
          className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-3.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden"
        >
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-text-dim transition-transform',
              open && 'rotate-90',
            )}
          />
          <h2 id="run-facts-title" className="m-0 text-body font-semibold">
            Details
          </h2>
        </summary>
        <CardContent className="border-t border-border pt-4">
          <dl className="m-0 flex flex-col gap-3.5">
            {run.workflow ? (
              <Fact term="Workflow">
                <span className="font-mono text-code break-all">{run.workflow.name}</span>
                <span className="block text-small text-text-muted">
                  At commit {run.workflow.commit.slice(0, 8)}
                </span>
              </Fact>
            ) : (
              <>
                <Fact term="Agent">
                  <span className="font-mono text-code break-all">{run.agent.name}</span>
                  <span className="block text-small text-text-muted">
                    {run.agent.source === 'built_in'
                      ? 'Built in'
                      : 'From the definitions Repository'}
                  </span>
                </Fact>
                {run.agent.commit ? (
                  <Fact term="Agent commit">
                    <code className="font-mono text-code text-text" title={run.agent.commit}>
                      {run.agent.commit.slice(0, 8)}
                    </code>
                  </Fact>
                ) : null}
                <Fact term="Provider">{PROVIDER_LABEL[run.provider]}</Fact>
                <Fact term="Model">
                  <span className="font-mono text-code break-all">{run.agent.model}</span>
                </Fact>
                <Fact term="Agent instructions">
                  {run.agent.instructions ? (
                    <RunAgentInstructions instructions={run.agent.instructions} />
                  ) : (
                    <span className="text-text-dim">None</span>
                  )}
                </Fact>
                <Fact term="Skills">
                  <RunSkills skills={run.agent.skills} />
                </Fact>
              </>
            )}
            {usesCodex(run) ? <CodexFacts /> : null}
            <Fact term="Start commit">
              <span className="font-mono text-code break-all">{run.startCommit}</span>
            </Fact>
            {run.runBranch ? (
              <Fact term="Run branch">
                <span className="font-mono text-code break-all">{run.runBranch}</span>
              </Fact>
            ) : null}
            <Fact term="Environment file">
              <EnvironmentFileFact run={run} />
            </Fact>
            <Fact term="MCP servers">
              <McpServersFact run={run} />
            </Fact>
            <Fact term="Created">
              <When iso={run.createdAt} />
            </Fact>
            <Fact term="Started">
              <When iso={run.startedAt} />
            </Fact>
            <Fact term="Finished">
              <When iso={run.finishedAt} />
            </Fact>
            {duration ? (
              <Fact term="Duration">
                <span className="font-mono text-code tabular-nums">{duration}</span>
              </Fact>
            ) : null}
            <Fact term="Run steps">
              <span className="tabular-nums">{stepsText(run)}</span>
            </Fact>
            <RunUsageFacts usage={run.usage} />
            <Fact term="Limits">{limitsText(run.limits)}</Fact>
          </dl>
          <div className="mt-3.5 flex flex-col gap-3 empty:hidden">
            {run.state === 'queued' ? <QueuedReason run={run} /> : null}
            <Stopped run={run} />
            <RunDeliveryNotes run={run} />
          </div>
        </CardContent>
      </details>
    </Card>
  );
}
