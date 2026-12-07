// The generated Zod schemas, apart from `index.ts` so that a route which only reads the API
// does not load them: import this file only where a response or a form is checked against one.
import * as sdk from './generated';
import type { PreviewLimitReachedProblem, RunEventOutput } from './generated';
import {
  zBringUpToDateRequest,
  zConnectRepositoryRequest,
  zCreateMcpServerRequest,
  zCreateProjectRequest,
  zPreviewLimitReachedProblem,
  zPreviewRefusedProblem,
  zRunEventOutput,
  zStartRunRequest,
} from './generated/zod.gen';
import { ApiError, type PreviewRefusal } from './index';
import { redirectToLogin } from './redirect-to-login';

/**
 * Generated from the OpenAPI document: client-side hints for forms only. The API applies
 * the full rules (e.g. whitespace normalization) and its 400/409 field errors are final.
 */
export const createProjectRequestHint = zCreateProjectRequest;

/** Generated hint for the MCP server form; the API's 400 and 409 field errors are final. */
export const createMcpServerRequestHint = zCreateMcpServerRequest;

/** Generated hint for the Connect repository form; the API's 422 field errors are final. */
export const connectRepositoryRequestHint = zConnectRepositoryRequest;

/** Generated hint for the New run form; the API trims the Task and its 422 field errors are final. */
export const startRunRequestHint = zStartRunRequest;

/** The bring-up-to-date note's rules as a client-side hint; the API stays authoritative. */
export const bringUpToDateRequestHint = zBringUpToDateRequest;

/**
 * The refusals of a 422 on saving the Preview settings, checked against the contract; none for
 * any other error.
 */
export function previewRefusalsOf(error: unknown): PreviewRefusal[] {
  if (!(error instanceof ApiError) || error.status !== 422) return [];
  const parsed = zPreviewRefusedProblem.safeParse(error.problem);
  return parsed.success ? parsed.data.refusals : [];
}

/**
 * The Previews running now, from a 409 on a build the limit refused, checked against the
 * contract; none for any other error.
 */
export function previewLimitOf(error: unknown): PreviewLimitReachedProblem | undefined {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined;
  const parsed = zPreviewLimitReachedProblem.safeParse(error.problem);
  return parsed.success ? parsed.data : undefined;
}

/**
 * `dropped` reconnects (also a 429: too many live logs open); `refused` is any other 4xx (the
 * session expired, or the Run is gone): reconnecting cannot help.
 */
export type RunEventStreamEnd = 'end' | 'dropped' | 'refused';

/** One stream message checked against the generated schema (the one list of event kinds). */
function isRunEvent(value: unknown): value is RunEventOutput {
  return zRunEventOutput.safeParse(value).success;
}

/**
 * `dropped` when the connection failed or closed early (or `signal` aborted, or a 429),
 * `refused` on another 4xx; reconnecting is the caller's (see `platform/realtime`). The
 * generated client does not retry here.
 */
export async function streamRunEvents(
  runId: string,
  after: number,
  handlers: { onOpen: () => void; onEvent: (event: RunEventOutput) => void; signal: AbortSignal },
): Promise<RunEventStreamEnd> {
  let opened = false;
  let ended = false;
  let status = 0;
  const { stream } = await sdk.streamRunEvents({
    path: { runId },
    query: { after },
    signal: handlers.signal,
    sseMaxRetryAttempts: 1,
    // Records the answer's status code, so a 4xx is told apart from a dropped connection.
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await fetch(input, init);
      status = response.status;
      return response;
    },
    onSseEvent: (message) => {
      if (!opened) {
        opened = true;
        handlers.onOpen();
      }
      if (message.event === 'end') ended = true;
    },
  });
  for await (const data of stream) {
    if (ended) break;
    if (isRunEvent(data)) handlers.onEvent(data);
  }
  if (status === 401) redirectToLogin();
  // Too many live logs open (429): a slot frees when another closes, so back off and try again
  // like after a drop instead of giving up.
  if (status === 429) return 'dropped';
  if (status >= 400 && status < 500) return 'refused';
  return ended ? 'end' : 'dropped';
}
