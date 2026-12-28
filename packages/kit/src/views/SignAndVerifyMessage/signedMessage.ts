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
  const lines = trimmed.replace(/\r\n?/g, '\n').split('\n');
  const network = begin.exec(lines[0])?.[1];
  const marker = lines.length - 4;
  if (
    !network ||
    marker < 2 ||
    lines[marker] !== signatureMarker ||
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

// RN exposes the resulting value, including any text outside the selection.
export function parseInsertedMessage(previous: string, next: string) {
  if (next.length === previous.length + 1 && next.startsWith(previous))
    return undefined;
  const start = next.indexOf('-----BEGIN ');
  if (start < 0) return undefined;
  const endMarker = ' SIGNED MESSAGE-----';
  const end = next.lastIndexOf(endMarker) + endMarker.length;
  if (end <= start) return undefined;
  const prefix = next.slice(0, start).trimEnd();
  const suffix = next.slice(end).trimStart();
  if (
    prefix.length + suffix.length > previous.length ||
    !previous.startsWith(prefix) ||
    !previous.endsWith(suffix)
  )
    return undefined;
  return parseSignedMessage(next.slice(start, end));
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
