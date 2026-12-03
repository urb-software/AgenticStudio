'use client';

import { PlugIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Banner } from '@/shared/components/banner';
import { EmptyState } from '@/shared/components/empty-state';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { ApiError, type McpServerOutput } from '../../../../platform/api';
import { useCheckMcpServer, useMcpServers } from '../../api/mcp-queries';
import { CheckLine, CheckTools } from './last-check';
import { RemoveServerDialog } from './remove-server-dialog';
import { ServerFormDialog } from './server-form-dialog';

const TITLE_ID = 'mcp-servers-title';

function ServerRow({
  server,
  onRemoved,
}: {
  server: McpServerOutput;
  onRemoved: (id: string) => void;
}) {
  const check = useCheckMcpServer(server.id);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const problem = check.error instanceof ApiError ? check.error.problem : undefined;
  return (
    <li
      data-server-id={server.id}
      className="flex flex-col gap-2 border-b border-border px-4 py-3 last:border-b-0"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-code font-semibold break-all">{server.name}</span>
        {server.hasToken ? <span className="text-small text-text-muted">Token set</span> : null}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            data-focus-target
            aria-label={`Check connection of ${server.name}`}
            loading={check.isPending}
            onClick={() => check.mutate()}
          >
            Check connection
          </Button>
          <Button
            ref={editButton}
            aria-label={`Edit ${server.name}`}
            onClick={() => setEditing(true)}
          >
            Edit
          </Button>
          <Button
            ref={removeButton}
            aria-label={`Remove ${server.name}`}
            onClick={() => setRemoving(true)}
          >
            Remove
          </Button>
        </span>
      </div>
      <code className="text-code break-all text-text-muted">{server.url}</code>
      <div role="status" className="flex flex-col gap-1">
        {check.isPending ? (
          <p className="m-0 text-small text-text-muted">Checking the connection…</p>
        ) : server.lastCheck ? (
          <CheckLine key={server.lastCheck.at} check={server.lastCheck} />
        ) : (
          <p className="m-0 text-small text-text-muted">Not checked yet.</p>
        )}
        {check.isError ? (
          <p className="m-0 text-small text-run-failed">
            {problem?.detail || 'Could not run the check. Try again.'}
          </p>
        ) : null}
      </div>
      {!check.isPending && server.lastCheck ? (
        <CheckTools serverName={server.name} check={server.lastCheck} />
      ) : null}
      {editing ? (
        <ServerFormDialog
          server={server}
          open
          onOpenChange={setEditing}
          returnFocusTo={editButton}
        />
      ) : null}
      {removing ? (
        <RemoveServerDialog
          server={server}
          open
          onOpenChange={setRemoving}
          returnFocusTo={removeButton}
          onRemoved={() => onRemoved(server.id)}
        />
      ) : null}
    </li>
  );
}

/**
 * The MCP servers registered in Studio, each with the result of its last connection check. A
 * server's tool names and descriptions are text from outside and are only ever shown as text.
 */
export function McpServers() {
  const { data, error, isPending, isError, isRefetching, refetch } = useMcpServers();
  const [adding, setAdding] = useState(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Where focus goes once the list has caught up: after a removed row is gone, or when a first
  // row has arrived. State, so that setting it runs the effect; `moved` marks the one handled.
  type FocusMove = { goneId?: string; presentId?: string; target: string };
  const [pendingFocus, setPendingFocus] = useState<FocusMove | null>(null);
  const moved = useRef<FocusMove | null>(null);
  const addedToEmpty = useRef(false);
  // The Add button gets focus back when its dialog closes, unless a first row takes it.
  const addReturn = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!pendingFocus || moved.current === pendingFocus || !data) return;
    const ids = data.items.map((item) => item.id);
    if (pendingFocus.goneId && ids.includes(pendingFocus.goneId)) return;
    if (pendingFocus.presentId && !ids.includes(pendingFocus.presentId)) return;
    const row = list.current?.querySelector(
      `[data-server-id="${pendingFocus.target}"] [data-focus-target]`,
    );
    const target = row instanceof HTMLElement ? row : addButtonRef.current;
    target?.focus();
    moved.current = pendingFocus;
  }, [pendingFocus, data]);

  function removed(id: string) {
    const items = data?.items ?? [];
    const at = items.findIndex((item) => item.id === id);
    const stays = items[at + 1] ?? items[at - 1];
    setPendingFocus({ goneId: id, target: stays?.id ?? 'add' });
  }

  const heading = <h1 className="m-0 text-page-title font-semibold tracking-[-0.015em]">MCP</h1>;
  const addButton = (
    <Button
      ref={addButtonRef}
      variant="primary"
      onClick={() => {
        addedToEmpty.current = (data?.items.length ?? 0) === 0;
        addReturn.current = addButtonRef.current;
        setAdding(true);
      }}
    >
      Add server
    </Button>
  );
  const addDialog = adding ? (
    <ServerFormDialog
      open
      onOpenChange={setAdding}
      returnFocusTo={addReturn}
      onAdded={(added) => {
        if (addedToEmpty.current) {
          addReturn.current = null;
          setPendingFocus({ presentId: added.id, target: added.id });
        }
      }}
    />
  ) : null;

  if (isPending) {
    return (
      <>
        {heading}
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading the MCP servers"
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
          title="Couldn't load the MCP servers"
          description={
            <span className="font-mono text-small">
              {error instanceof ApiError && error.status > 0
                ? `GET /api/mcp/servers: ${error.status}`
                : 'GET /api/mcp/servers: no answer'}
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
        <EmptyState
          icon={PlugIcon}
          title="No MCP servers yet"
          description="Register an MCP server by its name and https address, then check that it answers. A Run does not use a server yet."
          action={addButton}
        />
        {addDialog}
      </>
    );
  }
  return (
    <>
      {heading}
      <Banner tone="info">
        A server is contacted from Studio only when you check it. What it returns is shown as plain
        text.
      </Banner>
      <Card aria-labelledby={TITLE_ID}>
        <CardHeader>
          <CardTitle id={TITLE_ID}>Registered servers</CardTitle>
          {addButton}
        </CardHeader>
        <CardContent flush>
          <ul ref={list} aria-label="MCP servers" className="m-0 flex list-none flex-col p-0">
            {data.items.map((server) => (
              <ServerRow key={server.id} server={server} onRemoved={removed} />
            ))}
          </ul>
        </CardContent>
      </Card>
      {addDialog}
    </>
  );
}
