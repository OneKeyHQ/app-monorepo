// Same patterns as the desktop file logger (apps/desktop/app/logger.ts) and
// react-native-native-logger, which redact each message before writing it.
// Browser logs are stored as written, so they are redacted on export instead.
const SENSITIVE_LOG_PATTERNS: RegExp[] = [
  /\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/g,
  /\b[xyzXYZ](?:prv|pub)[1-9A-HJ-NP-Za-km-z]{107,108}\b/g,
  /(?:\b[a-z]{3,8}\b[\s,]+){11,}\b[a-z]{3,8}\b/g,
  /(?:Bearer|token[=:]?)\s*[A-Za-z0-9_.\-+/=]{20,}/g,
  /(?:eyJ|AAAA)[A-Za-z0-9+/=]{40,}/g,
];

// Raw private keys. The second branch steps over shorter hex (addresses, ids)
// in one go. Without it, scanning them again from every character takes most of
// the redaction time on a large export.
const HEX_KEY_OR_SHORTER_HEX = /((?:0x)?[0-9a-fA-F]{64})|[0-9a-fA-F]{8,63}/g;

const REDACTED = '[REDACTED]';
const PUBLIC_TX_ID = '(?:0x)?[0-9a-fA-F]{64}';
// Public transaction ids share the 64-hex shape of a raw private key. Keep
// them when they sit in a known transaction field; every other 64-hex value
// is still redacted.
const PUBLIC_TX_ID_FIELD = new RegExp(
  `("(?:txid|txId|txHash|transactionHash|transactionId|txids)"\\s*:\\s*)((?:"${PUBLIC_TX_ID}")|(?:\\[\\s*(?:"${PUBLIC_TX_ID}"\\s*,\\s*)*"${PUBLIC_TX_ID}"\\s*\\]))`,
  'g',
);

// Browser log messages are stored with this terminator. A message can hold
// bare "\n", so a phrase written one word per line stays in one entry.
export const LOG_ENTRY_END = '\r\n';

function redactEntry(entry: string) {
  const saved: string[] = [];
  const shielded = entry.replace(
    PUBLIC_TX_ID_FIELD,
    (_match, key: string, value: string) => {
      saved.push(value);
      return `${key}\u0000TX${saved.length - 1}\u0000`;
    },
  );
  const redacted = SENSITIVE_LOG_PATTERNS.reduce(
    (result, pattern) => result.replace(pattern, REDACTED),
    shielded.replace(HEX_KEY_OR_SHORTER_HEX, (match, key?: string) =>
      key ? REDACTED : match,
    ),
  );
  return saved.reduce(
    (result, value, index) => result.replace(`\u0000TX${index}\u0000`, value),
    redacted,
  );
}

// Applied entry by entry so a pattern never spans two log messages.
export function redactSensitiveLogText(text: string): string {
  return text.split(LOG_ENTRY_END).map(redactEntry).join(LOG_ENTRY_END);
}
