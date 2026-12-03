'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type FormEvent, type RefObject, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { Banner } from '@/shared/components/banner';
import { TextField } from '@/shared/components/text-field';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { toast } from '@/shared/ui/sonner';
import {
  ApiError,
  type CreateMcpServerRequest,
  createMcpServerRequestHint,
  type McpServerOutput,
} from '../../../../platform/api';
import { useCreateMcpServer, useUpdateMcpServer } from '../../api/mcp-queries';

const NAME_HELP = 'Lower-case letters, digits and "-", starting with a letter, at most 32.';

/** Plain messages for the client-side checks; the generated schema has zod's defaults. */
function hintMessage(issue: { code?: string }): string | undefined {
  if (issue.code === 'invalid_format')
    return `Use ${NAME_HELP.charAt(0).toLowerCase()}${NAME_HELP.slice(1)}`;
  if (issue.code === 'too_small') return 'Enter the address of the server.';
  if (issue.code === 'too_big') return 'The address is too long.';
  return undefined;
}

const resolver = zodResolver(createMcpServerRequestHint, { error: hintMessage });

/** A server field error (400 or 409 `errors[]`) that this form shows next to its field. */
function fieldErrorOf(error: unknown, path: 'name' | 'url'): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  return error.problem?.errors?.find((fieldError) => fieldError.path === path)?.message;
}

type ServerFormDialogProps = {
  /** The server to edit; none adds one. */
  server?: McpServerOutput;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gets the focus back when the dialog closes (it has no trigger of its own). */
  returnFocusTo: RefObject<HTMLElement | null>;
  /** Called with the server a successful add made. */
  onAdded?: (server: McpServerOutput) => void;
};

/** Adds a server by name and https address, or edits one; the API's refusals are final. */
export function ServerFormDialog({
  server,
  open,
  onOpenChange,
  returnFocusTo,
  onAdded,
}: ServerFormDialogProps) {
  const create = useCreateMcpServer();
  const update = useUpdateMcpServer(server?.id ?? '');
  const mutation = server ? update : create;
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateMcpServerRequest>({
    resolver,
    defaultValues: { name: server?.name ?? '', url: server?.url ?? '' },
  });
  const submitting = isSubmitting || mutation.isPending;
  const inFlight = useRef(false);

  function close() {
    reset({ name: server?.name ?? '', url: server?.url ?? '' });
    create.reset();
    update.reset();
    onOpenChange(false);
  }

  function changeOpen(next: boolean) {
    if (next) onOpenChange(true);
    else if (!submitting) close();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    if (inFlight.current) {
      event.preventDefault();
      return;
    }
    inFlight.current = true;
    void handleSubmit(onSubmit, () => {
      inFlight.current = false;
    })(event);
  }

  async function onSubmit(values: CreateMcpServerRequest) {
    try {
      if (server) {
        const changes = {
          ...(values.name === server.name ? {} : { name: values.name }),
          ...(values.url === server.url ? {} : { url: values.url }),
        };
        if (Object.keys(changes).length > 0) await update.mutateAsync(changes);
      } else {
        onAdded?.(await create.mutateAsync(values));
      }
    } catch (cause) {
      inFlight.current = false;
      const name = fieldErrorOf(cause, 'name');
      const url = fieldErrorOf(cause, 'url');
      if (name) setError('name', { type: 'server', message: name }, { shouldFocus: true });
      if (url) setError('url', { type: 'server', message: url }, { shouldFocus: !name });
      return;
    }
    inFlight.current = false;
    close();
    toast.success(server ? 'Server saved' : 'Server added');
  }

  const problem = mutation.error instanceof ApiError ? mutation.error.problem : undefined;
  const showBanner =
    mutation.error !== null &&
    !fieldErrorOf(mutation.error, 'name') &&
    !fieldErrorOf(mutation.error, 'url');
  const verb = server ? 'Save' : 'Add server';

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusTo.current?.focus();
        }}
      >
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>{server ? 'Edit MCP server' : 'Add MCP server'}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            {showBanner ? (
              <Banner tone="danger" title={problem?.title}>
                {problem?.detail || 'Could not save the server. Try again.'}
              </Banner>
            ) : null}
            <TextField
              label="Name"
              type="text"
              mono
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              help={NAME_HELP}
              error={errors.name?.message}
              readOnly={submitting}
              {...register('name')}
            />
            <TextField
              label="Address"
              type="text"
              inputMode="url"
              mono
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              help="An https address, for example https://mcp.example.com/mcp."
              error={errors.url?.message}
              readOnly={submitting}
              {...register('url')}
            />
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" disabled={submitting}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="primary" loading={submitting}>
              {submitting ? 'Saving…' : verb}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
