'use client';

import { KeyRoundIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { useRef, useState } from 'react';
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

const TITLE_ID = 'api-tokens-title';

const CELL = 'px-4 py-2.5 text-left align-top';

function reachLabel(token: ApiTokenOutput): string {
  if (token.reach.kind === 'all') return 'All Projects';
  const names = token.reach.projects.map((project) => project.name);
  return names.length > 0 ? names.join(', ') : 'No Project left';
}

function TokenRow({ token, now }: { token: ApiTokenOutput; now: Date }) {
  const expiresAt = new Date(token.expiresAt);
  const createdAt = new Date(token.createdAt);
  return (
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
        <Badge>{token.status === 'active' ? 'Active' : 'Expired'}</Badge>
      </td>
    </tr>
  );
}

/**
 * The API tokens screen: the list, and a dialog that creates one and shows its value once. A
 * token's value is never in the list; the API does not return it again.
 */
export function ApiTokens() {
  const { data, error, isPending, isError, isRefetching, refetch } = useApiTokens();
  const [creating, setCreating] = useState(false);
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
  return (
    <>
      {heading}
      {notice}
      <Card aria-labelledby={TITLE_ID}>
        <CardHeader>
          <CardTitle id={TITLE_ID}>Your tokens</CardTitle>
          {createAction}
        </CardHeader>
        <CardContent flush>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-small">
              <caption className="sr-only">API tokens</caption>
              <thead>
                <tr className="border-b border-border text-caption text-text-muted">
                  {[
                    'Name',
                    'Token',
                    'Scope',
                    'Reach',
                    'Created',
                    'Expires',
                    'Last used',
                    'Status',
                  ].map((column) => (
                    <th key={column} scope="col" className={`${CELL} font-medium`}>
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((token) => (
                  <TokenRow key={token.id} token={token} now={now} />
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      {dialog}
    </>
  );
}
