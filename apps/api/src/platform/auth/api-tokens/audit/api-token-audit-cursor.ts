import { type AuditCursor, UUID_PATTERN } from './api-token-audit.js';

/** An opaque page marker: the time and id of the last row shown. */
export function encodeCursor(cursor: AuditCursor): string {
  return Buffer.from(`${cursor.occurredAt.toISOString()}|${cursor.id}`).toString('base64url');
}

/** `undefined` for text that is not a marker this module wrote. */
export function decodeCursor(text: string): AuditCursor | undefined {
  const [time, id, extra] = Buffer.from(text, 'base64url').toString('utf8').split('|');
  if (time === undefined || id === undefined || extra !== undefined || !UUID_PATTERN.test(id)) {
    return undefined;
  }
  const occurredAt = new Date(time);
  return Number.isNaN(occurredAt.getTime()) || occurredAt.toISOString() !== time
    ? undefined
    : { occurredAt, id };
}
