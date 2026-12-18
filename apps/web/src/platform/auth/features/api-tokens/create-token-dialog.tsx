'use client';

import { type FormEvent, type RefObject, useState } from 'react';
import { Banner } from '@/shared/components/banner';
import { CopyButton } from '@/shared/components/copy-button';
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
import { Label } from '@/shared/ui/label';
import { NativeSelect } from '@/shared/ui/native-select';
import { ApiError, type CreateApiTokenRequest } from '../../../api';
import { useCreateApiToken, useProjectChoices } from './api-tokens-queries';
import {
  DEFAULT_EXPIRY,
  earliestCustomDate,
  type ExpiryChoice,
  expiresAtFor,
  latestCustomDate,
} from './expiry';

type FieldName = 'name' | 'projects' | 'expiresAt';
type FieldErrors = Partial<Record<FieldName, string>>;

const EXPIRY_OPTIONS: { value: ExpiryChoice; label: string }[] = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: 'custom', label: 'Custom date' },
];

/** The API's 400 and 409 field errors, by field; the API's wording is final. */
function serverFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof ApiError)) return {};
  const found: FieldErrors = {};
  for (const fieldError of error.problem?.errors ?? []) {
    // A bad id in the list is reported at its index, such as projects.0.
    const path = fieldError.path.split('.')[0];
    if (path === 'name' || path === 'projects' || path === 'expiresAt') {
      found[path] ??= fieldError.message;
    }
  }
  return found;
}

type CreateTokenDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gets the focus back when the dialog closes (it has no trigger of its own). */
  returnFocusTo: RefObject<HTMLElement | null>;
};

/**
 * Creates a token, then shows its value once. The value lives only in the create mutation's
 * result, so it is gone when the dialog unmounts or `reset` runs on close: the list never holds it.
 */
export function CreateTokenDialog({ open, onOpenChange, returnFocusTo }: CreateTokenDialogProps) {
  const create = useCreateApiToken();
  const projects = useProjectChoices(open);
  const [name, setName] = useState('');
  const [reach, setReach] = useState<'all' | 'listed'>('all');
  const [chosen, setChosen] = useState<string[]>([]);
  const [expiry, setExpiry] = useState<ExpiryChoice>(DEFAULT_EXPIRY);
  const [customDate, setCustomDate] = useState('');
  const [localErrors, setLocalErrors] = useState<FieldErrors>({});
  const created = create.data;
  const submitting = create.isPending;
  const now = new Date();

  const serverErrors = serverFieldErrors(create.error);
  const errors: FieldErrors = { ...serverErrors, ...localErrors };
  const problem = create.error instanceof ApiError ? create.error.problem : undefined;
  const showBanner = create.error !== null && Object.keys(serverErrors).length === 0;

  function close() {
    create.reset();
    onOpenChange(false);
  }

  function changeOpen(next: boolean) {
    if (next) onOpenChange(true);
    else if (!submitting) close();
  }

  function toggleProject(id: string) {
    setChosen((current) =>
      current.includes(id) ? current.filter((other) => other !== id) : [...current, id],
    );
    setLocalErrors((current) => ({ ...current, projects: undefined }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const found: FieldErrors = {};
    if (name.trim() === '') found.name = 'Enter a name for the token.';
    if (reach === 'listed' && chosen.length === 0) {
      found.projects = 'Choose at least one Project, or all Projects.';
    }
    const expiresAt = expiresAtFor(expiry, customDate, new Date());
    if (expiresAt === null) found.expiresAt = 'Choose a date in the future, up to 1 year away.';
    setLocalErrors(found);
    if (Object.keys(found).length > 0 || expiresAt === null) return;
    const request: CreateApiTokenRequest = {
      name: name.trim(),
      projects: reach === 'all' ? 'all' : chosen,
      expiresAt,
    };
    create.reset();
    create.mutate(request);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusTo.current?.focus();
        }}
      >
        {created ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <DialogHeader>
              <DialogTitle>Token created</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <Banner tone="warning">
                Copy the token now. It won&apos;t be shown again: Studio keeps only a hash of it.
              </Banner>
              <div className="flex flex-col gap-2">
                <Label htmlFor="api-token-value">Token for {created.name}</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <code
                    id="api-token-value"
                    data-testid="api-token-value"
                    className="min-w-0 flex-1 rounded-md border border-border bg-bg-subtle px-3 py-2 font-mono text-code break-all"
                  >
                    {created.value}
                  </code>
                  <CopyButton value={created.value} label="Copy the token" />
                </div>
              </div>
            </DialogBody>
            <DialogFooter>
              <Button variant="primary" onClick={close}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <DialogHeader>
              <DialogTitle>Create API token</DialogTitle>
            </DialogHeader>
            <DialogBody>
              {showBanner ? (
                <Banner tone="danger" title={problem?.title}>
                  {problem?.detail || 'Could not create the token. Try again.'}
                </Banner>
              ) : null}
              <TextField
                label="Name"
                type="text"
                autoComplete="off"
                help="Unique among the active tokens, for example the agent that will use it."
                error={errors.name}
                readOnly={submitting}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setLocalErrors((current) => ({ ...current, name: undefined }));
                }}
              />
              <fieldset
                className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
                aria-describedby={errors.projects ? 'api-token-projects-error' : undefined}
              >
                <legend className="mb-1.5 p-0 text-label font-medium">Reach</legend>
                <label className="flex items-center gap-2 text-small">
                  <input
                    type="radio"
                    name="reach"
                    checked={reach === 'all'}
                    disabled={submitting}
                    onChange={() => setReach('all')}
                  />
                  All Projects (including ones created later)
                </label>
                <label className="flex items-center gap-2 text-small">
                  <input
                    type="radio"
                    name="reach"
                    checked={reach === 'listed'}
                    disabled={submitting}
                    onChange={() => setReach('listed')}
                  />
                  Selected Projects
                </label>
                {reach === 'listed' ? (
                  projects.isPending ? (
                    <p className="m-0 text-small text-text-muted">Loading the Projects…</p>
                  ) : projects.isError ? (
                    <p className="m-0 text-small text-run-failed">
                      Could not load the Projects. Close the dialog and try again.
                    </p>
                  ) : projects.data.length === 0 ? (
                    <p className="m-0 text-small text-text-muted">There are no Projects yet.</p>
                  ) : (
                    <ul
                      aria-label="Projects"
                      className="m-0 flex max-h-48 list-none flex-col gap-1.5 overflow-y-auto rounded-md border border-border p-2.5"
                    >
                      {projects.data.map((project) => (
                        <li key={project.id}>
                          <label className="flex items-center gap-2 text-small">
                            <input
                              type="checkbox"
                              checked={chosen.includes(project.id)}
                              disabled={submitting}
                              onChange={() => toggleProject(project.id)}
                            />
                            {project.name}
                          </label>
                        </li>
                      ))}
                    </ul>
                  )
                ) : null}
                {errors.projects ? (
                  <p
                    id="api-token-projects-error"
                    role="alert"
                    className="m-0 text-code text-run-failed"
                  >
                    {errors.projects}
                  </p>
                ) : null}
              </fieldset>
              <div className="flex flex-col">
                <Label htmlFor="api-token-expiry" className="mb-1.5">
                  Expires
                </Label>
                <NativeSelect
                  id="api-token-expiry"
                  value={expiry}
                  disabled={submitting}
                  onChange={(event) => {
                    setExpiry(event.target.value as ExpiryChoice);
                    setLocalErrors((current) => ({ ...current, expiresAt: undefined }));
                  }}
                >
                  {EXPIRY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              {expiry === 'custom' ? (
                <TextField
                  label="Expiry date"
                  type="date"
                  min={earliestCustomDate(now)}
                  max={latestCustomDate(now)}
                  help="Up to 1 year from today. The token expires at the end of that day."
                  error={errors.expiresAt}
                  readOnly={submitting}
                  value={customDate}
                  onChange={(event) => {
                    setCustomDate(event.target.value);
                    setLocalErrors((current) => ({ ...current, expiresAt: undefined }));
                  }}
                />
              ) : errors.expiresAt ? (
                <p role="alert" className="m-0 text-code text-run-failed">
                  {errors.expiresAt}
                </p>
              ) : null}
              <p className="m-0 text-small text-text-muted">
                The token can only read. It cannot change anything in Studio.
              </p>
            </DialogBody>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost" disabled={submitting}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" variant="primary" loading={submitting}>
                {submitting ? 'Creating…' : 'Create token'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
