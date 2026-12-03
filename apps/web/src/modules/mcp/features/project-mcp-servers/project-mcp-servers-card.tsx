'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Banner } from '@/shared/components/banner';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { toast } from '@/shared/ui/sonner';
import { ApiError } from '../../../../platform/api';
import {
  useMcpServers,
  useProjectMcpServers,
  useSetProjectMcpServers,
} from '../../api/mcp-queries';

const TITLE_ID = 'project-mcp-servers-title';

/**
 * Which registered MCP servers the project's Runs get: one switch per server, saved together. A
 * Run takes them when it starts and at each Follow-up and keeps them while it works. A server's
 * tool answers are untrusted text: the operator switches on only servers to trust.
 */
export function ProjectMcpServersCard({ projectId }: { projectId: string }) {
  const registry = useMcpServers();
  const switchedOn = useProjectMcpServers(projectId);
  const save = useSetProjectMcpServers(projectId);
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const problem = save.error instanceof ApiError ? save.error.problem : undefined;

  const failed = registry.isError || switchedOn.isError;
  const pending = registry.isPending || switchedOn.isPending;

  return (
    <Card aria-labelledby={TITLE_ID}>
      <CardHeader>
        <CardTitle id={TITLE_ID}>MCP servers</CardTitle>
      </CardHeader>
      <CardContent>
        {pending && !failed ? (
          <div role="status" aria-busy="true" aria-label="Loading the MCP servers">
            <Skeleton className="h-[38px] w-full" />
          </div>
        ) : failed || !registry.data || !switchedOn.data ? (
          <div className="flex flex-col items-start gap-2">
            <p className="m-0 text-small text-run-failed">Couldn&apos;t load the MCP servers.</p>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                void registry.refetch();
                void switchedOn.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : registry.data.items.length === 0 ? (
          <p className="m-0 text-body text-text-muted">
            No MCP servers are registered yet.{' '}
            <Link href="/mcp" className="text-brand underline underline-offset-2">
              Add one in MCP servers
            </Link>
            .
          </p>
        ) : (
          <Choice
            servers={registry.data.items}
            saved={switchedOn.data.serverIds}
            picked={picked}
            saving={save.isPending}
            error={
              save.error
                ? { title: problem?.title, detail: problem?.detail || 'Could not save. Try again.' }
                : undefined
            }
            onPick={(next) => {
              save.reset();
              setPicked(next);
            }}
            onSave={(ids) =>
              save.mutate(ids, {
                onSuccess: () => {
                  setPicked(null);
                  toast.success('MCP servers saved');
                },
              })
            }
          />
        )}
      </CardContent>
    </Card>
  );
}

function Choice({
  servers,
  saved,
  picked,
  saving,
  error,
  onPick,
  onSave,
}: {
  servers: readonly { id: string; name: string; url: string }[];
  saved: readonly string[];
  picked: ReadonlySet<string> | null;
  saving: boolean;
  error: { title: string | undefined; detail: string } | undefined;
  onPick: (next: ReadonlySet<string>) => void;
  onSave: (ids: string[]) => void;
}) {
  // Only servers that are registered count, so one removed meanwhile never stays ticked.
  const registered = new Set(servers.map((server) => server.id));
  const savedSet = new Set(saved.filter((id) => registered.has(id)));
  const choice = picked ?? savedSet;
  const changed = choice.size !== savedSet.size || [...choice].some((id) => !savedSet.has(id));

  function toggle(id: string, on: boolean) {
    const next = new Set(choice);
    if (on) next.add(id);
    else next.delete(id);
    onPick(next);
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed && !saving) onSave(servers.filter((s) => choice.has(s.id)).map((s) => s.id));
      }}
    >
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="mb-1.5 p-0 text-small font-medium text-text">
          Switched on for this project
        </legend>
        {servers.map((server) => (
          <label
            key={server.id}
            className="flex min-h-9 min-w-0 cursor-pointer items-start gap-2.5 py-1 text-small"
          >
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-brand"
              // The name labels the switch and the address describes it.
              aria-labelledby={`${server.id}-name`}
              aria-describedby={`${server.id}-url`}
              checked={choice.has(server.id)}
              disabled={saving}
              onChange={(event) => toggle(server.id, event.target.checked)}
            />
            <span className="min-w-0">
              <span
                id={`${server.id}-name`}
                className="font-mono text-code font-semibold break-all text-text"
              >
                {server.name}
              </span>
              <span
                id={`${server.id}-url`}
                className="block font-mono text-code break-all text-text-muted"
              >
                {server.url}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {error ? (
        <Banner tone="danger" title={error.title}>
          {error.detail}
        </Banner>
      ) : null}
      <p className="m-0 text-small text-text-muted">
        A run of this project gets the servers that are switched on when it starts, and again at
        each Follow-up. A run that is working keeps the servers it had. What a server&apos;s tools
        answer is text from outside and can mislead an agent: switch on only servers you trust.
      </p>
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button type="submit" variant="primary" loading={saving} disabled={!changed}>
          {saving ? 'Saving…' : 'Save MCP servers'}
        </Button>
      </div>
    </form>
  );
}
