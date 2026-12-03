/** The answer was longer than the limit; reading stopped. */
export class AnswerTooLargeError extends Error {
  constructor() {
    super('The answer was too large.');
    this.name = 'AnswerTooLargeError';
  }
}

const EVENT_END = /\r?\n\r?\n/;

/**
 * Reads a response body as text, never more than `maxBytes`; the rest is not read. With
 * `isComplete`, reading also stops, and the stream is cancelled, once the text read so far is
 * complete (checked when a chunk ends an event of an event stream).
 */
export async function readBounded(
  response: Response,
  maxBytes: number,
  isComplete?: (text: string) => boolean,
): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new AnswerTooLargeError();
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new AnswerTooLargeError();
    }
    const chunk = decoder.decode(value, { stream: true });
    text += chunk;
    if (isComplete && EVENT_END.test(chunk) && isComplete(text)) {
      await reader.cancel().catch(() => undefined);
      return text;
    }
  }
  return text + decoder.decode();
}
