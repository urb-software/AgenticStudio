'use client';

import {
  CheckIcon,
  CircleDashedIcon,
  CircleSlashIcon,
  FlagIcon,
  HourglassIcon,
  LoaderCircleIcon,
  MapPinIcon,
  Undo2Icon,
  XIcon,
} from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import type { RunOutput } from '../../../../platform/api';
import { progressNodes, type ProgressNode } from './run-progress-model';

/** The state is always an icon and a word, so colour is never the only signal. */
const STATE: Record<ProgressNode['state'], { word: string; icon: typeof CheckIcon; tone: string }> =
  {
    pending: { word: 'Pending', icon: CircleDashedIcon, tone: 'text-run-queued' },
    running: { word: 'Running', icon: LoaderCircleIcon, tone: 'text-run-running' },
    done: { word: 'Done', icon: CheckIcon, tone: 'text-run-succeeded' },
    failed: { word: 'Did not finish', icon: XIcon, tone: 'text-run-failed' },
    waiting: { word: 'Waiting for you', icon: HourglassIcon, tone: 'text-run-awaiting' },
    passed: { word: 'Passed', icon: CheckIcon, tone: 'text-run-succeeded' },
    ahead: { word: 'Not reached yet', icon: CircleDashedIcon, tone: 'text-run-queued' },
    not_reached: { word: 'Not reached', icon: CircleSlashIcon, tone: 'text-text-muted' },
  };

function NodeBody({ node }: { node: ProgressNode }) {
  const view = STATE[node.state];
  const Icon = view.icon;
  return (
    <>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
        {node.kind === 'checkpoint' ? (
          <FlagIcon aria-hidden="true" className="size-3.5 shrink-0 self-center text-text-dim" />
        ) : null}
        <span className="font-mono text-code font-medium break-all">{node.id}</span>{' '}
        <span className="text-small text-text-muted">
          {node.kind === 'checkpoint' ? 'Checkpoint' : node.kind}
        </span>
      </span>{' '}
      <span className={cn('inline-flex items-center gap-1.5 text-small font-medium', view.tone)}>
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {view.word}
      </span>{' '}
      {node.current ? (
        <span className="inline-flex items-center gap-1.5 text-small font-semibold text-brand">
          <MapPinIcon aria-hidden="true" className="size-3.5 shrink-0" />
          Current
        </span>
      ) : null}{' '}
      {node.sentBack > 0 ? (
        <span className="inline-flex items-center gap-1.5 text-small text-run-awaiting">
          <Undo2Icon aria-hidden="true" className="size-3.5 shrink-0" />
          Sent back {node.sentBack} {node.sentBack === 1 ? 'time' : 'times'}
        </span>
      ) : null}
    </>
  );
}

const NODE =
  'flex h-full min-w-36 flex-col items-start gap-1 rounded-md border px-3 py-2 text-left';

/**
 * A Workflow Run's Phases and Checkpoints in the Workflow's order, with each one's state. Too many
 * for the width scroll inside this area, never the page. Choosing a node hands on the timeline
 * item it leads to; a node where nothing happened yet has none.
 */
export function RunProgressStrip({
  run,
  onChoose,
}: {
  run: RunOutput;
  onChoose: (target: string) => void;
}) {
  const nodes = progressNodes(run);
  if (nodes.length === 0) return null;
  return (
    <section aria-label="Progress" data-slot="run-progress" className="min-w-0">
      <div
        role="group"
        aria-label="Phases and Checkpoints in order"
        // Reachable by the keyboard so the hidden nodes can be scrolled to.
        tabIndex={0}
        className="max-w-full overflow-x-auto rounded-lg border border-border bg-surface p-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <ol className="m-0 flex min-w-max list-none items-stretch gap-2 p-0">
          {nodes.map((node) => (
            <li
              key={node.key}
              aria-current={node.current ? 'step' : undefined}
              data-state={node.state}
              className="flex"
            >
              {node.target === null ? (
                <div
                  className={cn(
                    NODE,
                    'border-dashed border-border text-text-muted',
                    node.current && 'border-2 border-brand',
                  )}
                  data-current={node.current || undefined}
                >
                  <NodeBody node={node} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onChoose(node.target!)}
                  className={cn(
                    NODE,
                    'cursor-pointer border-border bg-surface text-text hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11',
                    node.current && 'border-2 border-brand bg-brand-soft',
                  )}
                >
                  <NodeBody node={node} />
                </button>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
