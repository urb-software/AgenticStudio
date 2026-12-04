import type { LookupErrorCode } from '@agentic-studio/contracts';
import { PullRequestFailedError } from './github.js';

/** A lookup that cannot be answered: its code and the message for the operator. */
export class LookupRefusal extends Error {
  constructor(
    readonly code: LookupErrorCode,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'LookupRefusal';
  }
}

export const NOT_CONFIGURED =
  'The Agent account is not configured on the agent worker: set STUDIO_AGENT_GITHUB_TOKEN in ' +
  "the agent worker's .env and restart it.";

export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A refusal from the Git host as the lookup's own; anything else as it is. */
export function refusalOf(error: unknown, read = 'the pull request is read'): unknown {
  if (!(error instanceof PullRequestFailedError)) return error;
  return new LookupRefusal(
    error.retryAfterSeconds === undefined ? 'failed' : 'rate_limited',
    error.retryAfterSeconds === undefined
      ? error.message
      : `GitHub asked to wait (${error.retryAfterSeconds} seconds) before ${read} again.`,
    error.retryAfterSeconds,
  );
}
