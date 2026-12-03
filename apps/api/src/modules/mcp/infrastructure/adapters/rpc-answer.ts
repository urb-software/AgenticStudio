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

function fromEventStream(text: string, id: number): RpcAnswer | null {
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (data === '') continue;
    const answer = fromJson(data, id);
    if (answer) return answer;
  }
  return null;
}

/**
 * The answer to request `id` in a response of this content type: JSON, or an event stream whose
 * events carry JSON. `null` when it is neither or holds no such answer.
 */
export function readRpcAnswer(contentType: string, text: string, id: number): RpcAnswer | null {
  const type = contentType.toLowerCase();
  if (type.startsWith('application/json')) return fromJson(text, id);
  if (type.startsWith('text/event-stream')) return fromEventStream(text, id);
  return null;
}
