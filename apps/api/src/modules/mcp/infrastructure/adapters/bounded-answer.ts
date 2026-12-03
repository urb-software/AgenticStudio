/** The answer was longer than the limit; reading stopped. */
export class AnswerTooLargeError extends Error {
  constructor() {
    super('The answer was too large.');
    this.name = 'AnswerTooLargeError';
  }
}

/**
 * Reads a response body as text, never more than `maxBytes`; the rest is not read. With
 * `onText`, each decoded chunk is handed over instead of being kept; when it returns `true` the
 * stream is cancelled and reading stops.
 */
export async function readBounded(
  response: Response,
  maxBytes: number,
  onText?: (chunk: string) => boolean,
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
    if (!onText) {
      text += chunk;
    } else if (onText(chunk)) {
      await reader.cancel().catch(() => undefined);
      return '';
    }
  }
  const rest = decoder.decode();
  if (onText) {
    onText(rest);
    return '';
  }
  return text + rest;
}
