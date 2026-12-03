import { useState } from 'react';
import { StatusPill } from '@/shared/components/status-pill';
import { formatExactTime, formatTimeAgo } from '@/shared/lib/relative-time';
import type { McpConnectionCheckOutput } from '../../../../platform/api';

/** The line of a check's result: its state, when it ran and, if it failed, Studio's reason. */
export function CheckLine({ check }: { check: McpConnectionCheckOutput }) {
  // Read once per check: the parent keys this component by the check's time.
  const [now] = useState(() => Date.now());
  const at = new Date(check.at);
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-text-muted">
      <StatusPill status={check.ok ? 'succeeded' : 'failed'}>
        {check.ok ? 'Connected' : 'Failed'}
      </StatusPill>
      <span>
        Checked{' '}
        <time dateTime={check.at} title={formatExactTime(at)}>
          {formatTimeAgo(at, now)}
        </time>
      </span>
      {check.reason ? <span className="text-run-failed">{check.reason}</span> : null}
    </p>
  );
}

/**
 * The tools a passed check listed. What came from a server (names and descriptions) is rendered
 * as React text, never as markup, and no link is made from it.
 */
export function CheckTools({
  serverName,
  check,
}: {
  serverName: string;
  check: McpConnectionCheckOutput;
}) {
  if (!check.ok) return null;
  if (check.tools.length === 0) {
    return <p className="m-0 text-small text-text-muted">The server lists no tools.</p>;
  }
  return (
    <details className="text-small">
      <summary className="cursor-pointer text-text-muted">
        {check.tools.length} {check.tools.length === 1 ? 'tool' : 'tools'}
      </summary>
      <ul
        aria-label={`Tools of ${serverName}`}
        className="m-0 mt-2 flex list-none flex-col gap-2 p-0"
      >
        {check.tools.map((tool, index) => (
          <li key={`${tool.name}:${index}`} className="flex flex-col gap-0.5">
            <span className="font-mono text-code font-semibold break-all">{tool.name}</span>
            {tool.description ? (
              <span className="break-words whitespace-pre-wrap text-text-muted">
                {tool.description}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
