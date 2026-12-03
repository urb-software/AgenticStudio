import type {
  ConnectionOutcome,
  McpConnectionChecker,
} from '../../application/ports/connection-checker.js';
import { ConnectionCheck } from '../../domain/value-objects/connection-check.js';
import { AnswerTooLargeError, readBounded } from './bounded-answer.js';
import { ConnectionRefusal, networkReason } from './connection-failure.js';
import { readRpcAnswer } from './rpc-answer.js';

export interface ConnectionCheckerSettings {
  /** The one time limit of a whole check, in milliseconds. */
  timeoutMs: number;
  /** The most bytes read from one answer. */
  maxAnswerBytes: number;
  /** The most pages of the tool list that are followed. */
  maxPages: number;
  /** Tests pass a fetch that reaches an in-process server. */
  fetch: typeof fetch;
}

const DEFAULT_SETTINGS: ConnectionCheckerSettings = {
  timeoutMs: 10_000,
  maxAnswerBytes: 1024 * 1024,
  maxPages: 5,
  fetch: (input, init) => fetch(input, init),
};

const PROTOCOL_VERSION = '2025-06-18';
const MAX_CURSOR_LENGTH = 2048;
const NOT_MCP = 'The address did not answer like an MCP server.';
const HEADER_VALUE = /^[\x21-\x7e]{1,256}$/;

class TimedOutError extends Error {}

type Tool = { name: string; description: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sizeText(bytes: number): string {
  return bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0
    ? `${bytes / (1024 * 1024)} MiB`
    : `${bytes} bytes`;
}

/**
 * Checks a server over MCP's streamable HTTP: `initialize`, `initialized`, then `tools/list`.
 * No redirect is followed, one time limit covers it all, answers are size-limited, and the
 * outcome holds only Studio's own wording and tool names and descriptions.
 */
export class StreamableHttpConnectionChecker implements McpConnectionChecker {
  private readonly settings: ConnectionCheckerSettings;

  constructor(settings: Partial<ConnectionCheckerSettings> = {}) {
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
  }

  async check(url: string): Promise<ConnectionOutcome> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new TimedOutError());
      }, this.settings.timeoutMs);
    });
    try {
      return await Promise.race([this.run(url, controller.signal), deadline]);
    } catch (error) {
      return { ok: false, reason: this.reasonOf(error, controller.signal) };
    } finally {
      clearTimeout(timer);
    }
  }

  private reasonOf(error: unknown, signal: AbortSignal): string {
    if (error instanceof ConnectionRefusal) return error.reason;
    if (error instanceof TimedOutError || signal.aborted) {
      return `The check timed out after ${this.settings.timeoutMs / 1000} s.`;
    }
    if (error instanceof AnswerTooLargeError) {
      return `The answer was larger than ${sizeText(this.settings.maxAnswerBytes)}.`;
    }
    return networkReason(error);
  }

  private async run(url: string, signal: AbortSignal): Promise<ConnectionOutcome> {
    const initialized = await this.request(url, signal, {}, 1, 'initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'agentic-studio', version: '0' },
    });
    const sessionId = initialized.response.headers.get('mcp-session-id');
    const session: Record<string, string> =
      sessionId !== null && HEADER_VALUE.test(sessionId) ? { 'mcp-session-id': sessionId } : {};
    const negotiated = isRecord(initialized.answer) ? initialized.answer.protocolVersion : null;
    const headers = {
      ...session,
      'mcp-protocol-version':
        typeof negotiated === 'string' && HEADER_VALUE.test(negotiated)
          ? negotiated
          : PROTOCOL_VERSION,
    };
    try {
      await this.notify(url, signal, headers);
      return { ok: true, tools: await this.listTools(url, signal, headers) };
    } finally {
      if (session['mcp-session-id']) await this.endSession(url, signal, headers);
    }
  }

  private async listTools(
    url: string,
    signal: AbortSignal,
    headers: Record<string, string>,
  ): Promise<Tool[]> {
    const tools: Tool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < this.settings.maxPages; page += 1) {
      const { answer } = await this.request(
        url,
        signal,
        headers,
        page + 2,
        'tools/list',
        cursor === undefined ? {} : { cursor },
      );
      if (!isRecord(answer) || !Array.isArray(answer.tools)) throw new ConnectionRefusal(NOT_MCP);
      for (const item of answer.tools) {
        if (!isRecord(item) || typeof item.name !== 'string') continue;
        tools.push({
          name: item.name,
          description: typeof item.description === 'string' ? item.description : '',
        });
      }
      const next = answer.nextCursor;
      if (
        tools.length >= ConnectionCheck.MAX_TOOLS ||
        typeof next !== 'string' ||
        next === '' ||
        next.length > MAX_CURSOR_LENGTH
      ) {
        break;
      }
      cursor = next;
    }
    return tools.slice(0, ConnectionCheck.MAX_TOOLS);
  }

  /** Sends one request and returns the `result` of its answer; a JSON-RPC error is a refusal. */
  private async request(
    url: string,
    signal: AbortSignal,
    headers: Record<string, string>,
    id: number,
    method: string,
    params: object,
  ): Promise<{ response: Response; answer: unknown }> {
    const response = await this.post(url, signal, headers, { jsonrpc: '2.0', id, method, params });
    const text = await readBounded(response, this.settings.maxAnswerBytes);
    const answer = readRpcAnswer(response.headers.get('content-type') ?? '', text, id);
    if (!answer) throw new ConnectionRefusal(NOT_MCP);
    if (answer.error !== undefined) {
      throw new ConnectionRefusal('The server answered with an error.');
    }
    return { response, answer: answer.result };
  }

  private async notify(
    url: string,
    signal: AbortSignal,
    headers: Record<string, string>,
  ): Promise<void> {
    const response = await this.post(url, signal, headers, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    await response.body?.cancel().catch(() => undefined);
  }

  private async post(
    url: string,
    signal: AbortSignal,
    headers: Record<string, string>,
    message: object,
  ): Promise<Response> {
    const response = await this.settings.fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify(message),
      redirect: 'manual',
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new ConnectionRefusal('The server redirected the request; Studio does not follow it.');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new ConnectionRefusal(`The server answered HTTP ${response.status}.`);
    }
    return response;
  }

  /** Best effort: a server that cannot end its session changes nothing about the result. */
  private async endSession(
    url: string,
    signal: AbortSignal,
    headers: Record<string, string>,
  ): Promise<void> {
    try {
      const response = await this.settings.fetch(url, {
        method: 'DELETE',
        headers,
        redirect: 'manual',
        signal,
      });
      await response.body?.cancel().catch(() => undefined);
    } catch {
      // Ignored on purpose.
    }
  }
}
