'use client';

import {
  ArrowLeftIcon,
  BanIcon,
  RotateCcwIcon,
  FolderIcon,
  RefreshCwIcon,
  SearchXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Banner } from '@/shared/components/banner';
import { formatExactTime } from '@/shared/lib/relative-time';
import { EmptyState } from '@/shared/components/empty-state';
import { StatusPill } from '@/shared/components/status-pill';
import { TabPanel, Tabs } from '@/shared/components/tabs';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { ApiError, type RunOutput } from '../../../../platform/api';
import { useRun, useRunProject } from '../../api/runs-queries';
import { FAILURE_MESSAGE, RUN_STATE_VIEW, taskSummary } from '../../components/run-presentation';
import { failedRequest } from '../../components/failed-request';
import { FINAL_STATES } from '../../components/run-states';
import { StaleBanner } from '../../components/stale-banner';
import { CancelRunDialog } from '../cancel-run/cancel-run-dialog';
import { NewRunDialog } from '../new-run/new-run-dialog';
import { type FocusedFile, RunChanges } from '../run-changes/run-changes';
import { RunIssue } from './run-issue';
import { RunLog, type RunLogHandle } from '../run-log/run-log';
import { RunLogSource } from '../run-log/run-log-source';
import { RunMergeReview } from '../run-merge-review/run-merge-review';
import { AnswerQuestion, RunConversation } from './run-conversation';
import { RunCommits, RunDeliveryAttention } from './run-delivery';
import { RunFollowUp } from './run-follow-up';
import type { TimelineHandle } from './run-timeline';
import { RunPullRequest } from './run-pull-request';
import { ResumeRun } from './run-resume';

// Only a Run waiting at a Checkpoint shows the card, so it stays out of the first load.
const RunCheckpoint = dynamic(() => import('./run-checkpoint').then((m) => m.RunCheckpoint));

// The summary bar and the strip load apart from the shell, which shows the Run's title only.
const RunSummaryBar = dynamic(() => import('./run-summary-bar').then((m) => m.RunSummaryBar));
const RunProgressStrip = dynamic(() =>
  import('./run-progress-strip').then((m) => m.RunProgressStrip),
);

// Lazy like the rest: the shell imports this module for the Run's title only.
const RunDetails = dynamic(() => import('./run-details').then((m) => m.RunDetails));

// Each kind of Run loads only its own timeline.
const RunTimeline = dynamic(() => import('./run-timeline').then((m) => m.RunTimeline));
const AgentRunTimeline = dynamic(() =>
  import('./agent-run-timeline').then((m) => m.AgentRunTimeline),
);

/** The Run page's tabs: its log and what it changed. */
const RUN_TABS = [
  { value: 'log', label: 'Log' },
  { value: 'changes', label: 'Changes' },
];

/** The request the page makes (generated `getRun`), shown verbatim when it fails. */
const RUN_REQUEST = 'GET /api/runs/{runId}';

function LoadingRun() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading the run"
      className="flex flex-col gap-3"
    >
      <Skeleton className="h-7 w-72 max-w-full" />
      <Skeleton className="h-3.5 w-48" />
    </div>
  );
}

function Failure({ failure }: { failure: NonNullable<RunOutput['failure']> }) {
  return (
    <Banner tone="danger" title={FAILURE_MESSAGE[failure.code]}>
      {failure.detail ? (
        <span className="mt-1 block font-mono text-code break-words whitespace-pre-wrap">
          {failure.detail}
        </span>
      ) : null}
    </Banner>
  );
}

/** "Run again": the New run dialog, prefilled with the Run's Task and Provider. */
function RunAgain({ run }: { run: RunOutput }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" icon={RotateCcwIcon} onClick={() => setOpen(true)}>
        Run again
      </Button>
      <NewRunDialog
        projectId={run.projectId}
        initialValues={
          run.workflowName === null
            ? { task: run.task, agent: run.agent.name }
            : { task: run.task, workflow: run.workflowName }
        }
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

/**
 * "Cancel run" for a Run that is not finished: a danger trigger and the destructive confirm.
 * Once a running Run carries a cancel request it shows "Cancel requested…" instead, until the
 * agent worker has stopped it.
 */
function CancelRun({ run, onCancel }: { run: RunOutput; onCancel: () => void }) {
  if (run.cancelRequestedAt) {
    return (
      <Button variant="danger" icon={BanIcon} disabled>
        Cancel requested…
      </Button>
    );
  }
  return (
    <Button variant="danger" icon={BanIcon} onClick={onCancel}>
      Cancel run
    </Button>
  );
}

/**
 * The header's action: "Run again" for a finished Run, "Cancel run" otherwise. The cancel
 * confirm lives here, outside that switch, so it stays open with its answer when the Run turns
 * final meanwhile.
 */
function RunActions({ run }: { run: RunOutput }) {
  const [cancelOpen, setCancelOpen] = useState(false);
  return (
    <>
      {FINAL_STATES.includes(run.state) ? (
        <RunAgain run={run} />
      ) : (
        <CancelRun run={run} onCancel={() => setCancelOpen(true)} />
      )}
      <CancelRunDialog run={run} open={cancelOpen} onOpenChange={setCancelOpen} />
    </>
  );
}

function ProjectLink({ projectId }: { projectId: string }) {
  const { data } = useRunProject(projectId);
  return (
    <Link href={`/projects/${projectId}`} className="text-brand no-underline hover:underline">
      {data?.name ?? 'Project'}
    </Link>
  );
}

/**
 * The Run's title (the start of its Task), from the cached Run. The Studio Shell breadcrumb and
 * other modules use it; `fallback` shows while the Run is loading or unreadable (default "Run").
 */
export function RunTitle({ runId, fallback = 'Run' }: { runId: string; fallback?: string }) {
  const { data } = useRun(runId);
  return <>{data ? taskSummary(data.task) : fallback}</>;
}

export function RunDetail({ runId }: { runId: string }) {
  const { data: run, error, isPending, isError, isRefetching, refetch } = useRun(runId);
  const log = useRef<RunLogHandle>(null);
  const timeline = useRef<TimelineHandle>(null);
  const [tab, setTab] = useState<'log' | 'changes'>('log');
  const [focusedFile, setFocusedFile] = useState<FocusedFile | null>(null);
  /** Leads a finding's file to the Changes tab, where the file is selected when it changed. */
  const showFile = (path: string) => {
    flushSync(() => {
      setTab('changes');
      setFocusedFile({ path, at: Date.now() });
    });
  };
  /** Shows where a Run step starts in the log, switching to the Log tab first. */
  const showStep = (index: number) => {
    if (tab !== 'log') flushSync(() => setTab('log'));
    return log.current?.showStep(index) ?? false;
  };

  if (isPending) return <LoadingRun />;
  // A failed background poll keeps the last known Run on screen (below); only a first load
  // that failed replaces the page.
  if (!run) {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <EmptyState
          icon={SearchXIcon}
          title="Run not found"
          description="It may never have existed, or the link is wrong."
          action={
            <Button asChild icon={ArrowLeftIcon}>
              <Link href="/projects">Back to Projects</Link>
            </Button>
          }
        />
      );
    }
    return (
      <EmptyState
        tone="error"
        icon={TriangleAlertIcon}
        title="Couldn't load the run"
        description={
          <span className="font-mono text-small">{failedRequest(RUN_REQUEST, error)}</span>
        }
        action={
          <Button icon={RefreshCwIcon} loading={isRefetching} onClick={() => void refetch()}>
            Retry
          </Button>
        }
      />
    );
  }

  const view = RUN_STATE_VIEW[run.state];
  const taskAt = run.messages?.find((message) => message.kind === 'task')?.at ?? run.createdAt;

  return (
    <RunLogSource
      runId={run.id}
      generation={run.followUps}
      live={!FINAL_STATES.includes(run.state)}
    >
      <div className="flex flex-col gap-5">
        <header className="flex min-w-0 flex-col items-start gap-3 md:flex-row md:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="m-0 min-w-0 text-page-title font-semibold tracking-[-0.015em] break-words">
                {taskSummary(run.task)}
              </h1>
              <StatusPill status={view.pill}>{view.label}</StatusPill>
            </div>
            <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-text-muted">
              <span className="font-mono" title={run.id}>
                {run.id.slice(0, 8)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FolderIcon aria-hidden="true" className="size-3.5" />
                <ProjectLink projectId={run.projectId} />
              </span>
              {run.issue ? <RunIssue issue={run.issue} /> : null}
            </p>
          </div>
          <RunActions run={run} />
        </header>

        <RunSummaryBar run={run} />
        {run.workflow ? (
          <RunProgressStrip run={run} onChoose={(key) => timeline.current?.reveal(key)} />
        ) : null}

        {isError ? (
          <StaleBanner what="the run" retrying={isRefetching} onRetry={() => void refetch()} />
        ) : null}
        {run.question && run.state === 'waiting_for_operator' ? (
          <AnswerQuestion run={run} question={run.question} />
        ) : null}
        {run.waiting?.reason === 'checkpoint' &&
        run.waiting.checkpoint &&
        run.state === 'waiting_for_operator' ? (
          <RunCheckpoint
            run={run}
            checkpoint={run.waiting.checkpoint}
            onShowChanges={() => setTab('changes')}
          />
        ) : null}
        {run.failure ? <Failure failure={run.failure} /> : null}
        {run.resumable ? <ResumeRun run={run} /> : null}
        <RunDeliveryAttention run={run} />
        {run.pullRequest ? <RunPullRequest run={run} pullRequest={run.pullRequest} /> : null}

        {run.workflow ? (
          <RunTimeline run={run} onShowFile={showFile} handle={timeline} />
        ) : (
          <AgentRunTimeline run={run} />
        )}

        {FINAL_STATES.includes(run.state) && run.followUp ? (
          <RunFollowUp run={run} followUp={run.followUp} />
        ) : null}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[2fr_1fr]">
          {/* A Workflow Run's conversation stays a card; a Run with an agent has it in the timeline. */}
          {run.workflow && run.messages && run.messages.length > 1 ? (
            <RunConversation runId={run.id} messages={run.messages} onShowStep={showStep} />
          ) : (
            <Card aria-labelledby="run-task-title">
              <CardHeader>
                <CardTitle id="run-task-title">Task</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                <time dateTime={taskAt} className="text-caption text-text-dim tabular-nums">
                  {formatExactTime(new Date(taskAt))}
                </time>
                <p className="m-0 break-words whitespace-pre-wrap">{run.task}</p>
              </CardContent>
            </Card>
          )}
          <RunDetails run={run} />
        </div>

        <RunCommits run={run} />

        <Tabs
          items={RUN_TABS}
          label="Run"
          value={tab}
          onChange={(value) => setTab(value === 'changes' ? 'changes' : 'log')}
        >
          {/* Kept mounted while hidden: the live log keeps its stream and its place. */}
          <TabPanel value="log" forceMount>
            <RunLog ref={log} run={run} />
          </TabPanel>
          <TabPanel value="changes">
            <div className="flex min-w-0 flex-col gap-8">
              <RunMergeReview run={run} />
              <section aria-labelledby="run-diff-title" className="flex min-w-0 flex-col gap-3">
                <h2 id="run-diff-title" className="m-0 text-body font-semibold text-text">
                  Run diff, reported by the agent worker
                </h2>
                <RunChanges key={`${run.id}-${run.followUps}`} run={run} focus={focusedFile} />
              </section>
            </div>
          </TabPanel>
        </Tabs>
      </div>
    </RunLogSource>
  );
}
