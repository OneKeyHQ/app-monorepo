export const formatSignedMessage = ({
  message,
  address,
  signature,
  network,
}: {
  message: string;
  address: string;
  signature: string;
  network: string;
}) => `-----BEGIN ${network} SIGNED MESSAGE-----
${message}
-----BEGIN SIGNATURE-----
${address}
${signature}
-----END ${network} SIGNED MESSAGE-----`;

const begin = /^-----BEGIN (BITCOIN|ETHEREUM|SOLANA) SIGNED MESSAGE-----$/;
const signatureMarker = '-----BEGIN SIGNATURE-----';

export function parseSignedMessage(text: string) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('-----BEGIN ')) return undefined;
  // Copy all uses LF. Only undo CRLF conversion when the envelope uses it too.
  const separator = /\r\n?|\n/.exec(trimmed)?.[0];
  if (!separator) return undefined;
  const lines = trimmed.split(separator);
  const network = begin.exec(lines[0])?.[1];
  const marker = lines.length - 4;
  if (
    !network ||
    marker < 2 ||
    lines[marker] !== signatureMarker ||
    /[\r\n]/.test(lines[marker + 1]) ||
    /[\r\n]/.test(lines[marker + 2]) ||
    lines[marker + 3] !== `-----END ${network} SIGNED MESSAGE-----`
  )
    return undefined;
  const message = lines.slice(1, marker).join('\n');
  const address = lines[marker + 1].trim();
  const signature = lines[marker + 2].trim();
  if (
    !message ||
    !address ||
    !signature ||
    /-----END (?:BITCOIN|ETHEREUM|SOLANA) SIGNED MESSAGE-----\s*-----BEGIN (?:BITCOIN|ETHEREUM|SOLANA) SIGNED MESSAGE-----/.test(
      message,
    )
  )
    return undefined;
  return { message, address, signature };
}

export function parseInsertedMessage(
  previous: string,
  next: string,
  selection?: { start: number; end: number },
) {
  if (previous === next || !next.includes('-----BEGIN ')) return undefined;

  // A replacement may share both delimiters with the selected text.
  if (selection && selection.end <= previous.length) {
    const { start, end } = selection;
    const stop = next.length - (previous.length - end);
    if (
      start >= 0 &&
      start <= end &&
      start <= stop &&
      next.startsWith(previous.slice(0, start)) &&
      next.endsWith(previous.slice(end))
    ) {
      return parseSignedMessage(next.slice(start, stop));
    }
  }

  // Without a matching native selection, only trust the changed span.
  let left = 0;
  const limit = Math.min(previous.length, next.length);
  while (left < limit && previous[left] === next[left]) left += 1;
  let right = 0;
  while (
    right < limit - left &&
    previous[previous.length - 1 - right] === next[next.length - 1 - right]
  )
    right += 1;
  const fields = parseSignedMessage(next.slice(left, next.length - right));
  if (fields || left + right !== previous.length || !left) return fields;

  // The common prefix can consume the opening dashes. Accept another
  // insertion boundary only if removing the block restores the old text.
  const start = next.lastIndexOf('-----BEGIN ', left - 1);
  if (start < 0 || !next.endsWith(previous.slice(start))) return undefined;
  return parseSignedMessage(
    next.slice(start, start + (next.length - previous.length)),
  );
}

export function inferBitcoinFormat(signature: string, taproot: boolean) {
  if (taproot) return 'bip322';
  const text = signature.trim();
  if (!text) return 'bip137';
  if (text.length === 88 || text.length === 87) {
    const bytes = Buffer.from(text, 'base64');
    if (bytes.length === 65 && bytes[0] >= 27 && bytes[0] <= 42)
      return 'bip137';
  }
  return 'bip322';
}
