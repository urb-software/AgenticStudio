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
import { checkedUsage, reportedModel, tokenCount } from '../cli-usage.js';

/**
 * Reads the CLI's `--output-format stream-json --verbose` output of one Run step (one JSON object
 * per line). The recorded streams of the tested CLI version define the shapes; unknown types and
 * fields are ignored, never a failure.
 */

/** Longest text of one runner event (the protocol's limit). */
const EVENT_TEXT_MAX = 20_000;

/**
 * How the CLI's own error result says the subscription's usage limit was reached (only an error
 * result's text is matched, never the agent's messages).
 */
const USAGE_LIMIT_TEXT = /usage limit reached|hit your (usage )?limit/i;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;
const cut = (value: string): string =>
  value.length > EVENT_TEXT_MAX ? `${value.slice(0, EVENT_TEXT_MAX - 1)}…` : value;

interface ResultEvent {
  subtype: string;
  isError: boolean;
  text: string | undefined;
  structured: unknown;
  /** The step's Token usage as the CLI's result reports it; `undefined` when invalid or absent. */
  usage: StepUsage | undefined;
}

/** The states the CLI names for a server, in the protocol's words; anything else is `unknown`. */
const MCP_STATES: Record<string, McpServerStatus> = {
  connected: 'connected',
  failed: 'failed',
  'needs-auth': 'needs_auth',
  pending: 'pending',
  disabled: 'disabled',
};

/** A tool of an MCP server as the CLI names it: `mcp__<server>__<tool>`. */
const MCP_TOOL = /^mcp__([a-z][a-z0-9-]{0,31})__([A-Za-z0-9_.-]{1,100})$/;

/** How the process ended. */
export interface ProcessEnd {
  /** The exit code; `null` when it was killed or never started. */
  exitCode: number | null;
  /** It could not be started at all (e.g. the binary is missing). */
  spawnFailed: boolean;
}

/** What the step ended with: its result, or the error to throw after the events to log. */
export type StepOutcome =
  { result: RunStepResult; events: RunnerEvent[] } | { error: Error; events: RunnerEvent[] };

export class ClaudeStream {
  private session: string | undefined;
  private result: ResultEvent | undefined;
  private limit: { resetsAt?: number } | undefined;
  private lastText: string | undefined;
  private streamModel: string | undefined;
  private servers: McpServerStatusReport[] | undefined;

  /**
   * @param phase The Phase of the step: a review's result carries a Verdict.
   * @param requestedModel The model asked for; `resumed` steps get no CLI cost taken.
   * @param mcpServerNames The servers of the claim: the only ones whose state is reported.
   */
  constructor(
    private readonly phase?: { kind?: 'work' | 'review' },
    private readonly requestedModel?: string,
    private readonly resumed = false,
    private readonly mcpServerNames: readonly string[] = [],
  ) {}

  /**
   * The state of each server of the claim as the init event listed it; known whatever the step
   * ended with, so a failing step still reports it.
   */
  get mcpServers(): McpServerStatusReport[] {
    return this.servers ?? [];
  }

  /** The session id the CLI reported, once it has. */
  get sessionRef(): string | undefined {
    return this.session;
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
    const session = text(event.session_id);
    if (
      this.session === undefined &&
      session !== undefined &&
      session.length > 0 &&
      session.length <= SESSION_REF_MAX_LENGTH
    ) {
      this.session = session;
    }
    switch (event.type) {
      case 'assistant':
        this.noteModel(isObject(event.message) ? event.message.model : undefined);
        return this.assistant(event);
      case 'user':
        return this.toolResults(event);
      case 'system':
        if (event.subtype === 'init') {
          this.noteModel(event.model);
          this.noteServers(event.mcp_servers);
        }
        // A permission denial is only a notice: it does not fail the step.
        return event.subtype === 'permission_denied' ? [this.denial(event)] : [];
      case 'rate_limit_event':
        return this.rateLimit(event);
      case 'result':
        this.result = {
          subtype: text(event.subtype) ?? 'unknown',
          isError: event.is_error === true,
          text: text(event.result),
          structured: event.structured_output,
          usage: this.usageOf(event),
        };
        return [];
      default:
        return [];
    }
  }

  /** The state of each server of the claim, as the init event lists them; never a name beside it. */
  private noteServers(listed: unknown): void {
    if (this.mcpServerNames.length === 0 || !Array.isArray(listed)) return;
    const states = new Map<string, McpServerStatus>();
    for (const server of listed) {
      if (!isObject(server)) continue;
      const name = text(server.name);
      if (name === undefined || !MCP_SERVER_NAME_PATTERN.test(name)) continue;
      states.set(name, MCP_STATES[text(server.status) ?? ''] ?? 'unknown');
    }
    this.servers = this.mcpServerNames.flatMap((name) => {
      const status = states.get(name);
      return status === undefined ? [] : [{ name, status }];
    });
  }

  private noteModel(value: unknown): void {
    const named = text(value);
    if (named !== undefined && named.trim() !== '') this.streamModel = named.trim();
  }

  /**
   * The tokens are the result's own `usage` (that invocation's loop). The CLI's cost is kept only
   * for a step that started its session: on a resume it may carry the session's earlier cost.
   */
  private usageOf(event: Json): StepUsage | undefined {
    const own = isObject(event.usage) ? event.usage : undefined;
    if (!own) return undefined;
    const models = isObject(event.modelUsage) ? Object.entries(event.modelUsage) : [];
    // The main model is the one that wrote the most output.
    const main = models
      .flatMap(([model, value]) =>
        isObject(value) ? [{ model, output: tokenCount(value.outputTokens) ?? 0 }] : [],
      )
      .sort((a, b) => b.output - a.output)[0]?.model;
    const cost = event.total_cost_usd;
    return checkedUsage({
      model: reportedModel(main ?? this.streamModel, this.requestedModel),
      inputTokens: tokenCount(own.input_tokens),
      outputTokens: tokenCount(own.output_tokens),
      cacheReadTokens: tokenCount(own.cache_read_input_tokens),
      cacheWriteTokens: tokenCount(own.cache_creation_input_tokens),
      ...(!this.resumed && typeof cost === 'number' ? { reportedCostUsd: cost } : {}),
    });
  }

  private assistant(event: Json): RunnerEvent[] {
    const message = isObject(event.message) ? event.message : {};
    const content = Array.isArray(message.content) ? message.content : [];
    const events: RunnerEvent[] = [];
    for (const block of content) {
      if (!isObject(block)) continue;
      if (block.type === 'text') {
        const value = text(block.text)?.trim();
        if (value) {
          this.lastText = value;
          events.push({ type: 'message', text: cut(value) });
        }
      } else if (block.type === 'tool_use' && block.name === 'Bash') {
        const command = isObject(block.input) ? text(block.input.command) : undefined;
        if (command !== undefined) events.push({ type: 'command', text: cut(command) });
      } else if (block.type === 'tool_use') {
        // The server and the tool only: the call's input could hold anything the agent chose.
        const tool = MCP_TOOL.exec(text(block.name) ?? '');
        // Output, not a command: a tool call is not a line the agent typed in a shell.
        if (tool !== null) events.push({ type: 'output', text: `MCP ${tool[1]} · ${tool[2]}` });
      }
    }
    return events;
  }

  private toolResults(event: Json): RunnerEvent[] {
    const message = isObject(event.message) ? event.message : {};
    const content = Array.isArray(message.content) ? message.content : [];
    const events: RunnerEvent[] = [];
    for (const block of content) {
      if (!isObject(block) || block.type !== 'tool_result') continue;
      const parts = Array.isArray(block.content)
        ? block.content.flatMap((part) => (isObject(part) && text(part.text) ? [part.text] : []))
        : [text(block.content) ?? ''];
      const output = parts.join('\n');
      if (output !== '') events.push({ type: 'output', text: cut(output) });
    }
    return events;
  }

  private denial(event: Json): RunnerEvent {
    const tool = text(event.tool_name) ?? text(event.tool);
    return {
      type: 'notice',
      text: `A tool call was denied by the permission rules${tool ? ` (${tool})` : ''}; the agent goes on.`,
    };
  }

  private rateLimit(event: Json): RunnerEvent[] {
    const info = isObject(event.rate_limit_info) ? event.rate_limit_info : {};
    if (info.status !== 'rejected' || this.limit) return [];
    const resetsAt = typeof info.resetsAt === 'number' ? info.resetsAt : undefined;
    this.limit = resetsAt === undefined ? {} : { resetsAt };
    return [
      { type: 'notice', text: `The Claude Code usage limit was reached${resetText(resetsAt)}.` },
    ];
  }

  /** The text of the CLI's own error result, when the step ended with one. */
  get errorText(): string | undefined {
    return this.result?.isError ? this.result.text : undefined;
  }

  /** How the step ended, once the process has exited. */
  finish(end: ProcessEnd): StepOutcome {
    if (end.spawnFailed) {
      return {
        error: new AgentFailedError('Claude Code could not be started on the agent worker.'),
        events: [],
      };
    }
    const result = this.result;
    if (result && !result.isError && result.subtype === 'success' && end.exitCode === 0) {
      // The session comes only from the stream, never from the agent's output.
      const agent = resultSchemaFor(this.phase).safeParse(result.structured);
      const parsed = agent.success
        ? runStepResultSchema.safeParse({
            ...agent.data,
            ...(this.session ? { sessionRef: this.session } : {}),
            // From the CLI's own result, never from the agent's output.
            ...(result.usage ? { usage: result.usage } : {}),
            ...(this.servers !== undefined && this.servers.length > 0
              ? { mcpServers: this.servers }
              : {}),
          })
        : agent;
      if (parsed.success) return { result: parsed.data, events: [] };
      return {
        error: new AgentFailedError(
          this.phase?.kind === 'review'
            ? 'Claude Code ended the review without a valid structured result with a Verdict. Its final text is in the log.'
            : 'Claude Code ended without a valid structured result. Its final text is in the log.',
        ),
        events: this.finalText(result.text, 'its structured result was missing or not valid'),
      };
    }
    const errorText = result?.isError ? result.text : undefined;
    if (this.limit || (errorText !== undefined && USAGE_LIMIT_TEXT.test(errorText))) {
      const resetsAt = this.limit?.resetsAt ?? epochIn(errorText);
      return {
        error: new UsageLimitError(
          `The Claude Code usage limit was reached${resetText(resetsAt)}. ` +
            'Resume the run once the limit has reset.',
          this.session,
        ),
        events: [],
      };
    }
    if (result && (result.isError || result.subtype !== 'success')) {
      return {
        error: new AgentFailedError(`Claude Code ended with an error (${result.subtype}).`),
        events: this.finalText(result.text, 'it ended with an error'),
      };
    }
    const code = end.exitCode === null ? 'was stopped' : `exited with code ${end.exitCode}`;
    return {
      error: new AgentFailedError(
        result ? `Claude Code ${code}.` : `Claude Code ${code} without a result.`,
      ),
      events: [],
    };
  }

  private finalText(value: string | undefined, why: string): RunnerEvent[] {
    if (value === undefined || value.trim() === '') {
      return [{ type: 'notice', text: `Claude Code gave no final text (${why}).` }];
    }
    return [
      { type: 'notice', text: `Claude Code's final text follows (${why}).` },
      { type: 'message', text: cut(value) },
    ];
  }
}

/** "; it resets at <ISO time>" for a reset time in seconds since the epoch, else "". */
function resetText(resetsAt: number | undefined): string {
  if (resetsAt === undefined || !Number.isFinite(resetsAt) || resetsAt <= 0) return '';
  const date = new Date(resetsAt * 1000);
  return Number.isNaN(date.getTime()) ? '' : `; it resets at ${date.toISOString()}`;
}

/** The reset time in an older CLI's "Claude AI usage limit reached|<epoch seconds>" text. */
function epochIn(value: string | undefined): number | undefined {
  const match = value ? /\|(\d{9,11})\b/.exec(value) : null;
  return match ? Number(match[1]) : undefined;
}
