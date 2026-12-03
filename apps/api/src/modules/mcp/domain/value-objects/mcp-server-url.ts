export type InvalidMcpServerUrlReason =
  | 'empty'
  | 'too_long'
  | 'malformed'
  | 'not_https'
  | 'user_info'
  | 'fragment'
  | 'forbidden_character'
  | 'placeholder';

const MESSAGES: Record<InvalidMcpServerUrlReason, string> = {
  empty: 'Enter the address of the server.',
  too_long: 'The address is too long.',
  malformed: 'This is not an address. Enter it as https://host/path.',
  not_https: 'The address must start with https://.',
  user_info: 'The address must not contain a user name or a password.',
  fragment: 'The address must not contain a fragment (#).',
  forbidden_character: 'The address must not contain spaces or control characters.',
  placeholder: 'The address must not contain ${, which Claude Code would expand.',
};

export class InvalidMcpServerUrlError extends Error {
  constructor(readonly reason: InvalidMcpServerUrlReason) {
    super(MESSAGES[reason]);
    this.name = 'InvalidMcpServerUrlError';
  }
}

/**
 * The address of a server: absolute, `https`, no user name or password, no fragment, at most
 * {@link McpServerUrl.MAX_LENGTH} characters. The value is the address in its normal form.
 */
export class McpServerUrl {
  static readonly MAX_LENGTH = 2048;

  private constructor(readonly value: string) {}

  static of(raw: string): McpServerUrl {
    const text = raw.trim();
    if (text === '') throw new InvalidMcpServerUrlError('empty');
    if (text.length > McpServerUrl.MAX_LENGTH) throw new InvalidMcpServerUrlError('too_long');
    McpServerUrl.assertNoForbiddenText(text);
    let parsed: URL;
    try {
      parsed = new URL(text);
    } catch {
      throw new InvalidMcpServerUrlError('malformed');
    }
    if (parsed.protocol !== 'https:') throw new InvalidMcpServerUrlError('not_https');
    // The text is checked as well: `https://@host` parses to an empty user name.
    if (parsed.username !== '' || parsed.password !== '' || /^[^/?#]*\/\/[^/?#]*@/.test(text)) {
      throw new InvalidMcpServerUrlError('user_info');
    }
    if (text.includes('#')) throw new InvalidMcpServerUrlError('fragment');
    // Normalizing can produce what the text did not hold (full-width characters in a host).
    McpServerUrl.assertNoForbiddenText(parsed.href);
    if (parsed.href.length > McpServerUrl.MAX_LENGTH) {
      throw new InvalidMcpServerUrlError('too_long');
    }
    return new McpServerUrl(parsed.href);
  }

  private static assertNoForbiddenText(text: string): void {
    // eslint-disable-next-line no-control-regex
    if (/[\s\x00-\x1f\x7f]/u.test(text)) {
      throw new InvalidMcpServerUrlError('forbidden_character');
    }
    if (text.includes('${')) throw new InvalidMcpServerUrlError('placeholder');
  }

  /** Rebuilds an address the store holds; it was checked when it was kept. */
  static restore(value: string): McpServerUrl {
    return new McpServerUrl(value);
  }
}
