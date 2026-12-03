'use client';

import type { RefObject } from 'react';
import { Banner } from '@/shared/components/banner';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { toast } from '@/shared/ui/sonner';
import { ApiError, type McpServerOutput } from '../../../../platform/api';
import { useRemoveMcpServer } from '../../api/mcp-queries';

type RemoveServerDialogProps = {
  server: McpServerOutput;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gets the focus back when the dialog closes (it has no trigger of its own). */
  returnFocusTo: RefObject<HTMLElement | null>;
  /** Called once the server is removed, so the page can move focus somewhere that stays. */
  onRemoved: () => void;
};

/** Removing is a hard delete, so the operator confirms it. */
export function RemoveServerDialog({
  server,
  open,
  onOpenChange,
  returnFocusTo,
  onRemoved,
}: RemoveServerDialogProps) {
  const remove = useRemoveMcpServer(server.id);
  const problem = remove.error instanceof ApiError ? remove.error.problem : undefined;

  function changeOpen(next: boolean) {
    if (remove.isPending) return;
    if (!next) remove.reset();
    onOpenChange(next);
  }

  async function confirm() {
    // Awaited, not a callback of `mutate`: the row, and this dialog with it, goes when the list
    // is read again, and a callback of the mutation would then never run.
    try {
      await remove.mutateAsync();
    } catch {
      // The error is shown in the dialog.
      return;
    }
    remove.reset();
    onOpenChange(false);
    onRemoved();
    toast.success('Server removed');
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        destructive
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusTo.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Remove MCP server</DialogTitle>
          <DialogDescription>
            <span className="font-mono text-code font-semibold break-all">{server.name}</span>
            <br />
            <code className="text-code break-all">{server.url}</code>
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {remove.error ? (
            <Banner tone="danger" title={problem?.title}>
              {problem?.detail || 'Could not remove the server. Try again.'}
            </Banner>
          ) : null}
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-body">
            <li>The server and its last check are deleted from Studio.</li>
            <li>The server itself is untouched.</li>
          </ul>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={remove.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button variant="destructive" loading={remove.isPending} onClick={() => void confirm()}>
            {remove.isPending ? 'Removing…' : 'Remove server'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
