import {
  MCP_SERVER_NAME_PATTERN,
  type McpServerStatus,
  type McpServerStatusReport,
  type RunnerEvent,
  type RunStepResult,
  runStepResultSchema,
  type StepUsage,
  SESSION_REF_MAX_LENGTH,
} from '@agentic-studio/contracts';
import { resultSchemaFor } from '../agent-definition/index.js';
import { AgentFailedError, UsageLimitError } from '../runner.js';
import { withoutNulls } from './result-schema.js';
import { checkedUsage, reportedModel, tokenCount } from '../cli-usage.js';

/**
 * Reads the CLI's `codex exec --json` output of one Run step (one JSON event per line). The
 * recorded streams of the tested version define the shapes; unknown events, items and fields are
 * ignored. A failed turn, or an `error` without a completed turn, fails the step.
 */

/** Longest CLI reason taken into a failure detail. */
const REASON_MAX = 500;

/** Longest text of one runner event (the protocol's limit). */
const EVENT_TEXT_MAX = 20_000;

/** How the CLI's own failure says the plan's usage limit was reached (only failure events). */
const USAGE_LIMIT_TEXT = /usage[ _]limit|hit your (usage )?limit|rate[ _]limit[ _]reached/i;

/** A tool of an MCP server as the CLI names it. */
const MCP_TOOL_NAME = /^[A-Za-z0-9_.-]{1,100}$/;

/** A startup failure of a server: "MCP client for `<name>` failed to start: <reason>". */
const MCP_START_FAILURE = /MCP client for `([^`]{1,64})` failed to start\b/i;

/** How a failed call or a failed start says that the server could not be reached or used. */
const MCP_AUTH_TEXT =
  /\b401\b|unauthori[sz]ed|authentication|(?<![\w/.-])log ?in\b|needs[ _-]auth/i;
const MCP_CONNECTION_TEXT =
  /connect|refused|reset|unreachable|resolve|dns|tls|ssl|certificate|transport|network|handshake|error sending request|channel closed|failed to start|ECONN|ENOTFOUND/i;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;
const cut = (value: string): string =>
  value.length > EVENT_TEXT_MAX ? `${value.slice(0, EVENT_TEXT_MAX - 1)}…` : value;

/** How the process ended. */
export interface ProcessEnd {
  /** The exit code; `null` when it was killed or never started. */
  exitCode: number | null;
  /** It could not be started at all (e.g. the binary is missing). */
  spawnFailed: boolean;
}

/** Where the step's structured result comes from. */
export type ResultSource =
  /** A first step: the `--output-last-message` file's text (`undefined`: none written). */
  | { kind: 'file'; text: string | undefined }
  /** A resumed step: the last agent message of the stream. */
  | { kind: 'last-message' };

/** What the step ended with: its result, or the error to throw after the events to log. */
export type StepOutcome =
  { result: RunStepResult; events: RunnerEvent[] } | { error: Error; events: RunnerEvent[] };

/** The error text of a `turn.failed` or `error` event. */
function failureText(event: Json): string {
  const error = isObject(event.error) ? event.error : undefined;
  return (text(error?.message) ?? text(event.message) ?? '').trim();
}

export class CodexStream {
  private session: string | undefined;
  private completed = false;
  private turnFailed = false;
  private failures: string[] = [];
  private lastMessage: string | undefined;
  private readonly commands = new Set<string>();
  private usage: StepUsage | undefined;
  private readonly mcpCalls = new Set<string>();
  private readonly mcpStates = new Map<string, McpServerStatus>();

  /**
   * @param resumed A resumed step's session, kept when the stream reports none of its own.
   * @param phase The Phase of the step (a review's result carries a Verdict).
   * @param requestedModel The model asked for. @param mcpServerNames The claim's servers.
   */
  constructor(
    private readonly resumed?: string,
    private readonly phase?: { kind?: 'work' | 'review' },
    private readonly requestedModel?: string,
    private readonly mcpServerNames: readonly string[] = [],
  ) {}

  /**
   * What the stream shows of the claim's servers, in the claim's order: `connected` for one whose
   * tool call succeeded, `failed` or `needs_auth` for one that could not start or answer. The CLI
   * lists no servers at startup, so a server it never showed is left out (not known).
   */
  get mcpServers(): McpServerStatusReport[] {
    return this.mcpServerNames.flatMap((name) => {
      const status = this.mcpStates.get(name);
      return status === undefined ? [] : [{ name, status }];
    });
  }

  /** A server's state from what the CLI said; a call that succeeded is never undone. */
  private noteServer(name: string | undefined, status: McpServerStatus): void {
    if (name === undefined || !this.mcpServerNames.includes(name)) return;
    if (this.mcpStates.get(name) === 'connected') return;
    this.mcpStates.set(name, status);
  }

  /** The session id the CLI reported, else the resumed one. */
  get sessionRef(): string | undefined {
    return this.session ?? this.resumed;
  }

  /** One line of the CLI's output → the Run events it maps to (none for most lines). */
  accept(line: string): RunnerEvent[] {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      return [];
    }
    if (!isObject(event)) return [];
    switch (event.type) {
      case 'thread.started': {
        const id = text(event.thread_id);
        if (this.session === undefined && id && id.length <= SESSION_REF_MAX_LENGTH) {
          this.session = id;
        }
        return [];
      }
      case 'turn.completed':
        this.completed = true;
        this.usage = this.usageOf(event);
        return [];
      case 'turn.failed':
      case 'error': {
        const reason = failureText(event);
        this.noteStartFailure(reason);
        this.failures.push(reason);
        if (event.type === 'turn.failed') this.turnFailed = true;
        return [
          {
            type: 'notice',
            text: cut(`Codex reported a failure${reason ? `: ${reason}` : '.'}`),
          },
        ];
      }
      case 'item.started':
      case 'item.updated':
      case 'item.completed':
        return isObject(event.item) ? this.item(event.item, event.type) : [];
      default:
        return [];
    }
  }

  /**
   * The CLI reports the thread's running total, not the turn's (and keeps it across a resume),
   * so the scope is `session`. Its input count includes the cached input, which is split out.
   */
  private usageOf(event: Json): StepUsage | undefined {
    if (!isObject(event.usage)) return undefined;
    const input = tokenCount(event.usage.input_tokens);
    const cached = tokenCount(event.usage.cached_input_tokens);
    return checkedUsage({
      model: reportedModel(text(event.model), this.requestedModel),
      inputTokens: input === null || cached === null ? null : Math.max(0, input - cached),
      outputTokens: tokenCount(event.usage.output_tokens),
      cacheReadTokens: cached,
      cacheWriteTokens: 0,
      scope: 'session',
    });
  }

  private item(item: Json, phase: string): RunnerEvent[] {
    const id = text(item.id);
    switch (item.type) {
      case 'agent_message': {
        if (phase !== 'item.completed') return [];
        const value = text(item.text)?.trim();
        if (!value) return [];
        this.lastMessage = value;
        return [{ type: 'message', text: cut(value) }];
      }
      case 'command_execution': {
        const events: RunnerEvent[] = [];
        const command = text(item.command);
        // Each command once: when it starts, or when only its completion is seen.
        const key = id ?? command ?? '';
        if (command !== undefined && !this.commands.has(key) && phase !== 'item.updated') {
          this.commands.add(key);
          events.push({ type: 'command', text: cut(command) });
        }
        if (phase === 'item.completed') {
          const output = text(item.aggregated_output) ?? '';
          if (output !== '') events.push({ type: 'output', text: cut(output) });
        }
        return events;
      }
      case 'file_change': {
        if (phase !== 'item.completed') return [];
        const changes = Array.isArray(item.changes) ? item.changes : [];
        const paths = changes.flatMap((change) =>
          isObject(change) && text(change.path)
            ? [`${text(change.kind) ?? 'change'} ${text(change.path)}`]
            : [],
        );
        return [
          {
            type: 'notice',
            text: cut(
              paths.length > 0 ? `Files changed: ${paths.join(', ')}.` : 'Files were changed.',
            ),
          },
        ];
      }
      case 'mcp_tool_call':
        return this.mcpToolCall(item, id, phase);
      case 'error': {
        if (phase !== 'item.completed') return [];
        const message = text(item.message)?.trim();
        this.noteStartFailure(message ?? '');
        return [{ type: 'notice', text: cut(`Codex notice: ${message || 'an error item'}`) }];
      }
      default:
        return [];
    }
  }

  private noteStartFailure(reason: string): void {
    const name = MCP_START_FAILURE.exec(reason)?.[1];
    if (name === undefined) return;
    this.noteServer(name, MCP_AUTH_TEXT.test(reason) ? 'needs_auth' : 'failed');
  }

  /**
   * A call of an MCP server's tool: logged once, the server and the tool only (the arguments could
   * hold anything the agent chose); its end tells whether the server answered.
   */
  private mcpToolCall(item: Json, id: string | undefined, phase: string): RunnerEvent[] {
    const server = text(item.server);
    const tool = text(item.tool);
    if (server === undefined || !MCP_SERVER_NAME_PATTERN.test(server)) return [];
    const events: RunnerEvent[] = [];
    const key = id ?? `${server}/${tool ?? ''}`;
    if (
      tool !== undefined &&
      MCP_TOOL_NAME.test(tool) &&
      phase !== 'item.updated' &&
      !this.mcpCalls.has(key)
    ) {
      this.mcpCalls.add(key);
      // Output, not a command: it is the agent's tool call, not a line it typed in a shell.
      events.push({ type: 'output', text: `MCP ${server} · ${tool}` });
    }
    if (phase === 'item.completed') this.noteCall(server, item);
    return events;
  }

  private noteCall(server: string, item: Json): void {
    if (item.status === 'completed') {
      this.noteServer(server, 'connected');
      return;
    }
    if (item.status !== 'failed') return;
    const error = isObject(item.error) ? text(item.error.message) : text(item.error);
    if (error === undefined) return;
    if (MCP_AUTH_TEXT.test(error)) this.noteServer(server, 'needs_auth');
    else if (MCP_CONNECTION_TEXT.test(error)) this.noteServer(server, 'failed');
  }

  /** How the step ended, once the process has exited. */
  finish(end: ProcessEnd, source: ResultSource): StepOutcome {
    if (end.spawnFailed) {
      return {
        error: new AgentFailedError('Codex could not be started on the agent worker.'),
        events: [],
      };
    }
    // An `error` event the turn recovered from (it still completed, exit 0) is only a notice,
    // e.g. a reconnect; `turn.failed`, or an error with no completed turn, fails the step.
    const failed = this.turnFailed || (this.failures.length > 0 && !this.completed);
    const failure = failed
      ? this.failures.find((reason) => USAGE_LIMIT_TEXT.test(reason))
      : undefined;
    if (failure !== undefined) {
      return {
        error: new UsageLimitError(
          'The Codex usage limit was reached. Resume the run once the limit has reset.',
          this.sessionRef,
        ),
        events: [],
      };
    }
    if (failed) {
      const reason = this.failures.find(Boolean);
      return {
        error: new AgentFailedError(
          `Codex ended with an error${reason ? `: ${reason.slice(0, REASON_MAX)}` : '.'}`,
        ),
        events: [],
      };
    }
    if (end.exitCode !== 0 || !this.completed) {
      const code = end.exitCode === null ? 'was stopped' : `exited with code ${end.exitCode}`;
      return {
        error: new AgentFailedError(
          this.completed ? `Codex ${code}.` : `Codex ${code} without completing its turn.`,
        ),
        events: [],
      };
    }
    const raw = source.kind === 'file' ? source.text?.trim() : this.lastMessage;
    const parsed = parseResult(raw, this.sessionRef, this.phase, this.usage, this.mcpServers);
    if (parsed !== undefined) return { result: parsed, events: [] };
    return {
      error: new AgentFailedError(
        this.phase?.kind === 'review'
          ? 'Codex ended the review without a valid structured result with a Verdict. Its final text is in the log.'
          : 'Codex ended without a valid structured result. Its final text is in the log.',
      ),
      events: this.finalText(raw),
    };
  }

  private finalText(value: string | undefined): RunnerEvent[] {
    if (value === undefined || value === '') {
      return [{ type: 'notice', text: 'Codex gave no final text (no structured result).' }];
    }
    return [
      { type: 'notice', text: "Codex's final text follows (its structured result was not valid)." },
      { type: 'message', text: cut(value) },
    ];
  }
}

/**
 * The agent's JSON, validated strictly against the agent result schema, with the session from
 * the stream (never from the agent's output); `undefined` when it is not valid.
 */
function parseResult(
  raw: string | undefined,
  session: string | undefined,
  phase: { kind?: 'work' | 'review' } | undefined,
  usage: StepUsage | undefined,
  mcpServers: McpServerStatusReport[],
) {
  if (raw === undefined || raw === '') return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  // The strict output schema makes absent fields null.
  const agent = resultSchemaFor(phase).safeParse(withoutNulls(value));
  if (!agent.success) return undefined;
  const result = runStepResultSchema.safeParse({
    ...agent.data,
    ...(session ? { sessionRef: session } : {}),
    // From the CLI's own turn, never from the agent's output.
    ...(usage ? { usage } : {}),
    // What the CLI showed of the claim's servers, never the agent's own words.
    ...(mcpServers.length > 0 ? { mcpServers } : {}),
  });
  return result.success ? result.data : undefined;
}
