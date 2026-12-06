'use client';

import { type FormEvent, useId, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { issueNumberOf } from './issue-number';

type IssueFilterBarProps = {
  /** The Issue number the list is narrowed to, or `null`. */
  issue: number | null;
  onChange: (issue: number | null) => void;
};

/**
 * Narrows a Runs list to the Runs of one Issue: a number field with its button, and, while it is
 * on, a sentence saying so with one button to clear it. The number is checked here too; the API
 * is never asked about a value it would refuse.
 */
export function IssueFilterBar({ issue, onChange }: IssueFilterBarProps) {
  const id = useId();
  const [text, setText] = useState(issue === null ? '' : String(issue));
  const [problem, setProblem] = useState(false);
  // The address changed (Clear, Back, a shared link): the field follows it.
  const [seen, setSeen] = useState(issue);
  if (seen !== issue) {
    setSeen(issue);
    setText(issue === null ? '' : String(issue));
    setProblem(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const number = issueNumberOf(text);
    setProblem(number === null);
    if (number !== null) onChange(number);
  }

  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col">
          <Label htmlFor={`${id}-issue`} className="mb-1.5">
            Runs of Issue number
          </Label>
          <Input
            id={`${id}-issue`}
            inputMode="numeric"
            autoComplete="off"
            placeholder="123"
            className="w-36"
            value={text}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${id}-problem` : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(false);
            }}
          />
        </div>
        <Button type="submit">Show runs</Button>
        {issue === null ? null : (
          <Button type="button" variant="ghost" onClick={() => onChange(null)}>
            Clear filter
          </Button>
        )}
      </form>
      {problem ? (
        <p id={`${id}-problem`} role="alert" className="m-0 text-code text-run-failed">
          Enter the Issue&apos;s number, a whole number from 1.
        </p>
      ) : null}
      {issue === null ? null : (
        <p role="status" className="m-0 text-code text-text-muted">
          Showing the runs of Issue #{issue}.
        </p>
      )}
    </div>
  );
}
