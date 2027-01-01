import { OneKeyLocalError } from '../../errors';

import { isReadableArray, sanitizeLogPayload } from './sanitize';
import { ELogPrivacyKind } from './types';

import type { ILogPrivacyFinding } from './sanitize';
import type { ILogPrivacyDestination } from './types';

const LOG_INSTEAD: Record<ELogPrivacyKind, string> = {
  [ELogPrivacyKind.recoveryPhrase]:
    'Never log text the user typed or pasted. Log its length or a result code.',
  [ELogPrivacyKind.privateKey]:
    'Never log key material. Log the key type or a result code.',
  [ELogPrivacyKind.hexKey]:
    'Hex or base58 of this length can be a private key. For a transaction id or checksum, use a field name that says so, such as `txid` or `sha256`. Otherwise log a result code.',
  [ELogPrivacyKind.extendedPublicKey]:
    'It reveals every address of the account. Log the network id and derivation type.',
  [ELogPrivacyKind.urlCredential]:
    'Log the host, or use uriUtils.sanitizeUrlForTelemetry.',
  [ELogPrivacyKind.walletAddress]:
    'Log the network id or a boolean such as `hasAddress`. For an error, log its code or class name. If the field can only hold a public contract address, add it to logger/privacyGuard/publicFields.ts.',
  [ELogPrivacyKind.bytes]: 'Log the length.',
};

export class LogPrivacyError extends OneKeyLocalError {}

// A log entry is a list of arguments, and mostly holds one object.
function describeField(path: string): string {
  const [, index, field] = /^(?:\[(\d+)\]\.?)?(.*)$/.exec(path) ?? [];
  return field ? `field "${field}"` : `argument ${Number(index ?? 0) + 1}`;
}

function buildMessage(event: string, findings: ILogPrivacyFinding[]): string {
  const lines = findings.map(
    ({ field, kind }) =>
      `[LogPrivacyGuard] Log event "${event}", ${describeField(field)} holds a ${kind}. ${LOG_INSTEAD[kind]}`,
  );
  return Array.from(new Set(lines)).join('\n');
}

const reportedInDev = new Set<string>();

// Never called in production. The message never holds the value.
function report(event: string, findings: ILogPrivacyFinding[]) {
  const message = buildMessage(event, findings);
  if (process.env.NODE_ENV === 'test') {
    throw new LogPrivacyError(message);
  }
  if (reportedInDev.has(message)) {
    return;
  }
  reportedInDev.add(message);
  console.error(message);
  // Uncaught on purpose: it opens the error overlay, and the code that logs
  // goes on as it does in production.
  setTimeout(() => {
    throw new LogPrivacyError(message);
  });
}

/**
 * The check every log entry and analytics event passes before it leaves the
 * app. Returns the payload with private values masked. In production that is
 * all it does. In development it also reports the event and field, and in tests
 * it throws.
 */
export function guardLogPayload<T extends unknown[] | object>(
  payload: T,
  options: {
    destination: ILogPrivacyDestination;
    event: string;
    // For a payload that is reported elsewhere.
    silent?: boolean;
  },
): T {
  let result: ReturnType<typeof sanitizeLogPayload<T>>;
  try {
    result = sanitizeLogPayload(payload, options);
  } catch {
    // Logging must never break the app, and nothing unchecked may leave.
    return (
      isReadableArray(payload) ? ['[log check failed]'] : { redacted: 'failed' }
    ) as T;
  }
  if (
    process.env.NODE_ENV !== 'production' &&
    !options.silent &&
    result.findings.length > 0
  ) {
    report(options.event, result.findings);
  }
  return result.payload;
}

/** The same for a text that is written without an event, never reported. */
export function guardLogText(
  text: string,
  destination: ILogPrivacyDestination,
): string {
  const [safeText] = guardLogPayload([text], {
    destination,
    event: '',
    silent: true,
  });
  return safeText;
}
