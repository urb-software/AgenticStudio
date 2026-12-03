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
 * Reads an event stream chunk by chunk and keeps the answer to one request. Work is linear: a
 * chunk is scanned once (with at most one CR carried over), and the unfinished event is a list of
 * parts that is joined only when its event ends.
 */
export class EventStreamAnswer {
  answer: RpcAnswer | null = null;
  private parts: string[] = [];
  private endsWithNewline = false;
  private heldCr = false;

  constructor(private readonly id: number) {}

  /** Takes the next chunk of text; `true` once the answer to the request has arrived. */
  push(chunk: string): boolean {
    if (this.answer) return true;
    // A CR at the end may be the first half of CRLF, so it waits for the next chunk.
    const text = (this.heldCr ? '\r' : '') + chunk;
    this.heldCr = text.endsWith('\r');
    let rest = (this.heldCr ? text.slice(0, -1) : text).replace(/\r\n?/g, '\n');
    while (rest !== '') {
      let end = -1;
      let skip = 0;
      if (this.endsWithNewline && rest.startsWith('\n')) {
        end = 0;
        skip = 1;
      } else {
        end = rest.indexOf('\n\n');
        skip = 2;
      }
      if (end < 0) {
        this.parts.push(rest);
        this.endsWithNewline = rest.endsWith('\n');
        return false;
      }
      this.answer = this.answerIn(this.parts.join('') + rest.slice(0, end));
      this.parts = [];
      this.endsWithNewline = false;
      if (this.answer) return true;
      rest = rest.slice(end + skip);
    }
    return false;
  }

  /** At the end of the stream: an event it did not end with a blank line still counts. */
  finish(): RpcAnswer | null {
    if (!this.answer) {
      this.answer = this.answerIn(this.parts.join(''));
      this.parts = [];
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
