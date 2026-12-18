'use client';

import {
  ChevronDownIcon,
  ChevronRightIcon,
  KeyRoundIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import { Badge } from '@/shared/components/badge';
import { Banner } from '@/shared/components/banner';
import { EmptyState } from '@/shared/components/empty-state';
import { formatExactTime, formatTimeAgo } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { ApiError, type ApiTokenOutput } from '../../../api';
import { useApiTokens } from './api-tokens-queries';
import { CreateTokenDialog } from './create-token-dialog';
import { expiresInLabel } from './expiry';
import { RevokeAllDialog, RevokeTokenDialog } from './revoke-token-dialogs';
import { TokenHistory } from './token-history';

const TITLE_ID = 'api-tokens-title';

const CELL = 'px-4 py-2.5 text-left align-top';

function reachLabel(token: ApiTokenOutput): string {
  if (token.reach.kind === 'all') return 'All Projects';
  const names = token.reach.projects.map((project) => project.name);
  return names.length > 0 ? names.join(', ') : 'No Project left';
}

const COLUMNS = [
  'Name',
  'Token',
  'Scope',
  'Reach',
  'Created',
  'Expires',
  'Last used',
  'Status',
  'Actions',
] as const;

const STATUS_LABEL = { active: 'Active', expired: 'Expired', revoked: 'Revoked' } as const;

function TokenRow({
  token,
  now,
  onRevoke,
}: {
  token: ApiTokenOutput;
  now: Date;
  onRevoke: (token: ApiTokenOutput) => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const expiresAt = new Date(token.expiresAt);
  const createdAt = new Date(token.createdAt);
  const historyId = `api-token-history-${token.id}`;
  return (
    <Fragment>
      <tr className="border-b border-border last:border-b-0">
        <th scope="row" className={`${CELL} font-semibold break-words`}>
          {token.name}
        </th>
        <td className={`${CELL} font-mono text-code`}>{token.prefix}…</td>
        <td className={CELL}>{token.scope}</td>
        <td className={`${CELL} break-words`}>{reachLabel(token)}</td>
        <td className={`${CELL} whitespace-nowrap`}>
          <time dateTime={token.createdAt} title={formatExactTime(createdAt)}>
            {formatTimeAgo(createdAt, now.getTime())}
          </time>
        </td>
        <td className={`${CELL} whitespace-nowrap`}>
          <time dateTime={token.expiresAt} title={formatExactTime(expiresAt)}>
            {expiresInLabel(expiresAt, now)}
          </time>
        </td>
        <td className={`${CELL} whitespace-nowrap`}>
          {token.lastUsedAt ? (
            <time dateTime={token.lastUsedAt} title={formatExactTime(new Date(token.lastUsedAt))}>
              {formatTimeAgo(new Date(token.lastUsedAt), now.getTime())}
            </time>
          ) : (
            <span aria-label="Never used" className="text-text-dim">
              —
            </span>
          )}
        </td>
        <td className={CELL}>
          <Badge>{STATUS_LABEL[token.status]}</Badge>
          {token.revokedAt ? (
            <time
              dateTime={token.revokedAt}
              title={formatExactTime(new Date(token.revokedAt))}
              className="ml-2 text-text-muted"
            >
              {formatTimeAgo(new Date(token.revokedAt), now.getTime())}
            </time>
          ) : null}
        </td>
        <td className={CELL}>
          <div className="flex flex-wrap items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              icon={showHistory ? ChevronDownIcon : ChevronRightIcon}
              aria-expanded={showHistory}
              aria-controls={historyId}
              aria-label={`History of ${token.name}`}
              onClick={() => setShowHistory((open) => !open)}
            >
              History
            </Button>
            {token.status === 'active' ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Revoke ${token.name}`}
                onClick={() => onRevoke(token)}
              >
                Revoke
              </Button>
            ) : null}
          </div>
        </td>
      </tr>
      {showHistory ? (
        <tr id={historyId} className="border-b border-border last:border-b-0">
          <td colSpan={COLUMNS.length} className={`${CELL} bg-surface-muted`}>
            <TokenHistory tokenId={token.id} tokenName={token.name} />
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

/** The API tokens screen: the list, create (the value is shown once), and revoke. */
export function ApiTokens() {
  const { data, error, isPending, isError, isRefetching, refetch } = useApiTokens();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiTokenOutput | null>(null);
  /** How many tokens the Revoke all confirmation names, fixed when it opens. */
  const [revokingAll, setRevokingAll] = useState<number | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);

  const heading = (
    <h1 className="m-0 text-page-title font-semibold tracking-[-0.015em]">API tokens</h1>
  );
  const createAction = (
    <Button ref={createButton} variant="primary" onClick={() => setCreating(true)}>
      Create token
    </Button>
  );
  const switchedOff = data?.accessEnabled === false;
  const notice = switchedOff ? (
    <Banner tone="warning" title="Token access is switched off">
      Every API token is refused until STUDIO_API_TOKENS_ENABLED is set to true on the server. You
      can still create tokens meanwhile.
    </Banner>
  ) : null;
  const dialog = creating ? (
    <CreateTokenDialog open onOpenChange={setCreating} returnFocusTo={createButton} />
  ) : null;

  if (isPending) {
    return (
      <>
        {heading}
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading the API tokens"
          className="flex flex-col gap-3"
        >
          <Skeleton className="h-3.5 w-64 max-w-full" />
          <Skeleton className="h-3.5 w-40" />
        </div>
      </>
    );
  }
  if (isError) {
    return (
      <>
        {heading}
        <EmptyState
          tone="error"
          icon={TriangleAlertIcon}
          title="Couldn't load the API tokens"
          description={
            <span className="font-mono text-small">
              {error instanceof ApiError && error.status > 0
                ? `GET /api/api-tokens: ${error.status}`
                : 'GET /api/api-tokens: no answer'}
            </span>
          }
          action={
            <Button icon={RefreshCwIcon} loading={isRefetching} onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      </>
    );
  }
  if (data.items.length === 0) {
    return (
      <>
        {heading}
        {notice}
        <EmptyState
          icon={KeyRoundIcon}
          title="No API tokens yet"
          description="An API token lets one of your own agents or scripts read Studio for the Projects you choose, until it expires."
          action={createAction}
        />
        {dialog}
      </>
    );
  }
  const now = new Date();
  const activeCount = data.items.filter((token) => token.status === 'active').length;
  return (
    <>
      {heading}
      {notice}
      <Card aria-labelledby={TITLE_ID}>
        <CardHeader>
          <CardTitle id={TITLE_ID}>Your tokens</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            {activeCount > 0 ? (
              <Button variant="destructive" onClick={() => setRevokingAll(activeCount)}>
                Revoke all tokens
              </Button>
            ) : null}
            {createAction}
          </div>
        </CardHeader>
        <CardContent flush>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-small">
              <caption className="sr-only">API tokens</caption>
              <thead>
                <tr className="border-b border-border text-caption text-text-muted">
                  {COLUMNS.map((column) => (
                    <th key={column} scope="col" className={`${CELL} font-medium`}>
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((token) => (
                  <TokenRow key={token.id} token={token} now={now} onRevoke={setRevoking} />
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      {dialog}
      {revoking ? (
        <RevokeTokenDialog
          token={revoking}
          returnFocusTo={createButton}
          onOpenChange={(open) => {
            if (!open) setRevoking(null);
          }}
        />
      ) : null}
      {revokingAll !== null ? (
        <RevokeAllDialog
          count={revokingAll}
          returnFocusTo={createButton}
          onOpenChange={(open) => {
            if (!open) setRevokingAll(null);
          }}
        />
      ) : null}
    </>
  );
}
