'use client';

import { type RefObject, useRef, useState } from 'react';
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
import { ApiError, type ApiTokenOutput } from '../../../api';
import { useRevokeAllApiTokens, useRevokeApiToken } from './api-tokens-queries';

type ConfirmProps = {
  title: string;
  description: string;
  /** What revoking does, in the plural or the singular as the dialog needs. */
  consequence: string;
  confirmLabel: string;
  /** Starts the revocation; `onSuccess` runs when it is done. */
  run: (onSuccess: () => void) => void;
  isPending: boolean;
  error: Error | null;
  reset: () => void;
  onOpenChange: (open: boolean) => void;
  /** Where focus goes after a revoke, as the revoked row's button is gone. */
  returnFocusTo: RefObject<HTMLElement | null>;
};

/** The confirm both revocations share (design system: "Destructive = confirm"). */
function ConfirmRevoke({
  title,
  description,
  consequence,
  confirmLabel,
  run,
  isPending,
  error,
  reset,
  onOpenChange,
  returnFocusTo,
}: ConfirmProps) {
  const revoked = useRef(false);
  // The button that opened this dialog; Radix has no trigger here to give focus back to.
  const [opener] = useState(() => document.activeElement);
  const problem = error instanceof ApiError ? error.problem : undefined;

  function changeOpen(next: boolean) {
    if (isPending) return;
    if (!next) reset();
    onOpenChange(next);
  }

  function confirm() {
    run(() => {
      revoked.current = true;
      reset();
      onOpenChange(false);
    });
  }

  return (
    <Dialog open onOpenChange={changeOpen}>
      <DialogContent
        destructive
        aria-describedby="revoke-description"
        onCloseAutoFocus={(event) => {
          // A cancel gives focus back to the opener; after a revoke that button is gone.
          event.preventDefault();
          const back =
            revoked.current || !(opener instanceof HTMLElement) ? returnFocusTo.current : opener;
          back?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription id="revoke-description">{description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {error ? (
            <Banner tone="danger" title={problem?.title}>
              {problem?.detail || 'Could not revoke. Try again.'}
            </Banner>
          ) : null}
          <p className="m-0 text-body">{consequence}</p>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button variant="destructive" loading={isPending} onClick={confirm}>
            {isPending ? 'Revoking…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Confirms revoking one token. Mount it to open it; it closes through `onOpenChange`. */
export function RevokeTokenDialog({
  token,
  onOpenChange,
  returnFocusTo,
}: {
  token: ApiTokenOutput;
  onOpenChange: (open: boolean) => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const revoke = useRevokeApiToken();
  return (
    <ConfirmRevoke
      title="Revoke this token?"
      description={`${token.name} (${token.prefix}…)`}
      consequence="Anything using it stops working at once. A revoked token cannot be used again."
      confirmLabel="Revoke token"
      run={(onSuccess) => revoke.mutate(token.id, { onSuccess })}
      isPending={revoke.isPending}
      error={revoke.error}
      reset={revoke.reset}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
    />
  );
}

/** Confirms revoking every active token, naming how many there are. */
export function RevokeAllDialog({
  count,
  onOpenChange,
  returnFocusTo,
}: {
  count: number;
  onOpenChange: (open: boolean) => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const revokeAll = useRevokeAllApiTokens();
  const noun = count === 1 ? 'token' : 'tokens';
  return (
    <ConfirmRevoke
      title="Revoke all tokens?"
      description={`${count} active ${noun} will be revoked.`}
      consequence={
        count === 1
          ? 'Anything using it stops working at once. A revoked token cannot be used again.'
          : 'Anything using them stops working at once. Revoked tokens cannot be used again.'
      }
      confirmLabel={`Revoke ${count} ${noun}`}
      run={(onSuccess) => revokeAll.mutate(undefined, { onSuccess })}
      isPending={revokeAll.isPending}
      error={revokeAll.error}
      reset={revokeAll.reset}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
    />
  );
}
