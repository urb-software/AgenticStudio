/** The JSON-RPC answer to one request, as far as a connection check reads it. */
export interface RpcAnswer {
  result?: unknown;
  error?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function answerTo(candidate: unknown, id: number): RpcAnswer | null {
  if (!isRecord(candidate) || candidate.jsonrpc !== '2.0' || candidate.id !== id) return null;
  if (!('result' in candidate) && !('error' in candidate)) return null;
  return { result: candidate.result, error: candidate.error };
}

function fromJson(text: string, id: number): RpcAnswer | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  // A batch answers with a list.
  for (const candidate of Array.isArray(parsed) ? parsed : [parsed]) {
    const answer = answerTo(candidate, id);
    if (answer) return answer;
  }
  return null;
}

/**
 * Reads an event stream chunk by chunk and keeps the answer to one request. Only the part of an
 * event that is not finished yet is carried over, so each event is parsed once.
 */
export class EventStreamAnswer {
  answer: RpcAnswer | null = null;
  private pending = '';

  constructor(private readonly id: number) {}

  /** Takes the next chunk of text; `true` once the answer to the request has arrived. */
  push(chunk: string): boolean {
    if (this.answer) return true;
    // A lone CR at the end may be the first half of CRLF, so it waits for the next chunk.
    const text = this.pending + chunk;
    const tail = text.endsWith('\r') ? '\r' : '';
    const events = text
      .slice(0, text.length - tail.length)
      .replace(/\r\n?/g, '\n')
      .split('\n\n');
    this.pending = (events.pop() ?? '') + tail;
    for (const event of events) {
      this.answer = this.answerIn(event);
      if (this.answer) return true;
    }
    return false;
  }

  /** At the end of the stream: an event it did not end with a blank line still counts. */
  finish(): RpcAnswer | null {
    if (!this.answer) {
      this.answer = this.answerIn(this.pending.replace(/\r\n?/g, '\n'));
      this.pending = '';
    }
    return this.answer;
  }

  private answerIn(event: string): RpcAnswer | null {
    const data = event
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    return data === '' ? null : fromJson(data, this.id);
  }
}

/** The answer to request `id` in a JSON response; `null` when it is not JSON or holds none. */
export function readRpcAnswer(contentType: string, text: string, id: number): RpcAnswer | null {
  return contentType.toLowerCase().startsWith('application/json') ? fromJson(text, id) : null;
}
