'use client';

import { RefreshCwIcon } from 'lucide-react';
import { Badge } from '@/shared/components/badge';
import { Banner } from '@/shared/components/banner';
import { formatExactTime, formatTimeAgo } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { ApiError, type ApiTokenHistoryItemOutput } from '../../../api';
import { useApiTokenHistory } from './api-tokens-queries';

const CELL = 'px-3 py-2 text-left align-top';

const ACTION_LABEL: Record<string, string> = {
  'token.created': 'Created',
  'token.revoked': 'Revoked',
  'token.revoke_all': 'Revoked (all tokens)',
  'request.denied': 'Request denied',
};

/** Keyed by the contract's reason type, so a new reason fails the type check until it has a label. */
const REASON_LABEL: Record<NonNullable<ApiTokenHistoryItemOutput['reason']>, string> = {
  unknown_token: 'Unknown token',
  tokens_disabled: 'Token access switched off',
  revoked: 'Token revoked',
  expired: 'Token expired',
  missing_scope: 'Scope missing',
  route_not_open: 'Endpoint not open to tokens',
  rate_limited: 'Rate limit reached',
  outside_reach: "Outside the token's reach",
  not_found_or_outside_reach: "Not found, or outside the token's reach",
  too_many_streams: 'Too many live streams',
};

function projectLabel(item: ApiTokenHistoryItemOutput) {
  if (item.project === null) {
    return (
      <span aria-label="No Project" className="text-text-dim">
        —
      </span>
    );
  }
  return item.project.name ?? 'Deleted Project';
}

function HistoryRow({ item, now }: { item: ApiTokenHistoryItemOutput; now: number }) {
  const at = new Date(item.occurredAt);
  return (
    <tr className="border-b border-border last:border-b-0">
      <td className={`${CELL} whitespace-nowrap`}>
        <time dateTime={item.occurredAt} title={formatExactTime(at)}>
          {formatTimeAgo(at, now)}
        </time>
      </td>
      <td className={CELL}>{ACTION_LABEL[item.action] ?? item.action}</td>
      <td className={CELL}>
        <Badge>{item.result === 'ok' ? 'OK' : 'Denied'}</Badge>
      </td>
      <td className={CELL}>{item.reason === null ? '' : REASON_LABEL[item.reason]}</td>
      <td className={`${CELL} break-words`}>{projectLabel(item)}</td>
      <td className={`${CELL} font-mono text-code`}>{item.ip}</td>
    </tr>
  );
}

/** One token's audit history, newest first: lifecycle events and denied requests. */
export function TokenHistory({ tokenId, tokenName }: { tokenId: string; tokenName: string }) {
  const history = useApiTokenHistory(tokenId, true);

  if (history.isPending) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={`Loading the history of ${tokenName}`}
        className="flex flex-col gap-3"
      >
        <Skeleton className="h-3.5 w-64 max-w-full" />
        <Skeleton className="h-3.5 w-40" />
      </div>
    );
  }
  if (history.isError) {
    const { error } = history;
    return (
      <Banner tone="danger" title="Couldn't load the history">
        <span className="font-mono text-small">
          {error instanceof ApiError && error.status > 0
            ? `GET /api/api-tokens/…/history: ${error.status}`
            : 'GET /api/api-tokens/…/history: no answer'}
        </span>
        <div className="mt-2">
          <Button
            icon={RefreshCwIcon}
            loading={history.isRefetching}
            onClick={() => void history.refetch()}
          >
            Retry
          </Button>
        </div>
      </Banner>
    );
  }
  const items = history.data.pages.flatMap((page) => page.items);
  if (items.length === 0) return <p className="m-0 text-text-muted">No history yet.</p>;
  const now = new Date().getTime();
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-small">
          <caption className="sr-only">History of {tokenName}</caption>
          <thead>
            <tr className="border-b border-border text-caption text-text-muted">
              {['Time', 'Action', 'Result', 'Reason', 'Project', 'IP'].map((column) => (
                <th key={column} scope="col" className={`${CELL} font-medium`}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <HistoryRow key={item.id} item={item} now={now} />
            ))}
          </tbody>
        </table>
      </div>
      {history.hasNextPage ? (
        <div>
          <Button loading={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
            Show older
          </Button>
        </div>
      ) : null}
    </div>
  );
}
