import { randomUUID } from 'node:crypto';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * A request id we are willing to echo back and write into logs. Anything a
 * client sends is untrusted, so we accept only a conservative character set
 * and a bounded length. Without this check a caller could inject newlines
 * (forging log lines) or megabytes of junk into every log record.
 */
const SANE_REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;

export function isSaneRequestId(value: unknown): value is string {
  return typeof value === 'string' && SANE_REQUEST_ID.test(value);
}

/**
 * Reuse the caller's correlation id when it looks sane, so a trace can be
 * followed across a proxy or a future mobile retry; otherwise mint one.
 */
export function resolveRequestId(headerValue: unknown): string {
  // Express collapses a repeated header into a comma-joined string, which
  // will not match the pattern, so that case falls through to a fresh UUID.
  return isSaneRequestId(headerValue) ? headerValue : randomUUID();
}
