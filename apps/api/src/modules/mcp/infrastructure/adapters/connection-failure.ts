/** A check ended for a reason Studio words itself; the text never repeats what a server sent. */
export class ConnectionRefusal extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'ConnectionRefusal';
  }
}

const NETWORK_REASONS: Record<string, string> = {
  ENOTFOUND: 'The host name was not found.',
  EAI_AGAIN: 'The host name was not found.',
  ECONNREFUSED: 'The connection was refused.',
  ECONNRESET: 'The connection was reset.',
  EPIPE: 'The connection was reset.',
  ETIMEDOUT: 'The connection timed out.',
  UND_ERR_CONNECT_TIMEOUT: 'The connection timed out.',
};

const CERTIFICATE_CODE =
  /^(CERT_|ERR_TLS_CERT|ERR_SSL|UNABLE_TO_|DEPTH_ZERO_SELF_SIGNED|SELF_SIGNED_CERT|HOSTNAME_MISMATCH)/;

/** The reason for a failure of the connection itself, from its error code and nothing else. */
export function networkReason(error: unknown): string {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  const code =
    typeof cause === 'object' && cause !== null && 'code' in cause ? String(cause.code) : '';
  if (CERTIFICATE_CODE.test(code)) return 'The TLS certificate was not accepted.';
  return NETWORK_REASONS[code] ?? 'The connection failed.';
}
