import { Buffer } from 'buffer';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

export type ITotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';
export type ITotpDigits = 6 | 8;

export type IParsedTotpAccount = {
  /** Transient index within the scanned batch (preserves duplicate entries without deduplication). */
  batchEntryIndex: number;
  issuer: string;
  account: string;
  secretBytes: Uint8Array;
  secretHex: string;
  algorithm: ITotpAlgorithm;
  digits: ITotpDigits;
  period: number;
};

export type ITotpExportSecretPayload = {
  recordId: number;
  issuer: string;
  account: string;
  secretHex: string;
  algorithm: ITotpAlgorithm;
  digits: ITotpDigits;
  period: number;
};

export type ITotpQrParseErrorCode =
  | 'empty_input'
  | 'invalid_format'
  | 'split_batch_unsupported'
  | 'unsupported_entry'
  | 'empty_accounts';

export type ITotpQrBatchMeta = {
  batchId: number;
  batchSize: number;
  batchIndex: number;
};

export type ITotpQrParseResult =
  | {
      ok: true;
      source: 'google_migration' | 'otpauth_totp';
      sourceLabel: string;
      accounts: IParsedTotpAccount[];
      batch?: ITotpQrBatchMeta;
    }
  | {
      ok: false;
      code: ITotpQrParseErrorCode;
      message: string;
    };

export type IExportQrBudgetEstimate = {
  byteLength: number;
  maxBytes: number;
  exceedsLimit: boolean;
  estimatedQrCount: number;
};

export const TOTP_DEFAULT_MAX_ACCOUNTS = 50;
export const TOTP_DEFAULT_PERIOD = 30;
export const TOTP_MIN_SECRET_BYTES = 10;
export const TOTP_MAX_SECRET_BYTES = 128;
/**
 * Conservative byte budget for a single static migration QR code so standard mobile cameras
 * (Google Authenticator, 1Password, Authy, etc.) can reliably scan it from a phone screen.
 */
export const MAX_EXPORT_QR_URI_BYTES = 1800;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_LOOKUP: Record<string, number> = Object.fromEntries(
  BASE32_ALPHABET.split('').map((ch, idx) => [ch, idx]),
);

const GOOGLE_ALGO_UNSPECIFIED = 0;
const GOOGLE_ALGO_SHA1 = 1;
const GOOGLE_ALGO_SHA256 = 2;
const GOOGLE_ALGO_SHA512 = 3;

const GOOGLE_DIGITS_UNSPECIFIED = 0;
const GOOGLE_DIGITS_SIX = 1;
const GOOGLE_DIGITS_EIGHT = 2;

const GOOGLE_OTP_TYPE_UNSPECIFIED = 0;
const GOOGLE_OTP_TYPE_HOTP = 1;
const GOOGLE_OTP_TYPE_TOTP = 2;

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (
    clean.length === 0 ||
    clean.length % 2 !== 0 ||
    !/^[0-9a-fA-F]+$/.test(clean)
  ) {
    throw new OneKeyLocalError('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function wipeUint8Array(bytes: Uint8Array | null | undefined): void {
  if (bytes && bytes.length > 0) {
    bytes.fill(0);
  }
}

export function wipeParsedTotpAccounts(
  accounts: IParsedTotpAccount[] | null | undefined,
): void {
  if (!accounts) return;
  for (const item of accounts) {
    wipeUint8Array(item.secretBytes);
    item.secretHex = '';
  }
  accounts.length = 0;
}

export function decodeBase32(input: string): Uint8Array | null {
  const normalized = input
    .trim()
    .replace(/[\s-]+/g, '')
    .replace(/=+$/, '')
    .toUpperCase();

  if (normalized.length === 0) {
    return null;
  }

  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    const idx = BASE32_LOOKUP[ch];
    if (idx === undefined) {
      return null;
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((value >>> bits) & 0xff);
    }
  }

  if (output.length === 0) {
    return null;
  }

  return new Uint8Array(output);
}

// ---------------------------------------------------------------------------
// Minimal zero-eval Protobuf wire-format reader / writer for Google
// Authenticator MigrationPayload (CSP & React Native safe).
// ---------------------------------------------------------------------------

class ProtoReader {
  private pos = 0;

  constructor(private readonly buf: Uint8Array) {}

  get eof(): boolean {
    return this.pos >= this.buf.length;
  }

  readVarintBigInt(): bigint {
    let result = 0n;
    let shift = 0n;
    for (let i = 0; i < 10; i += 1) {
      if (this.pos >= this.buf.length) {
        throw new OneKeyLocalError('Truncated protobuf varint');
      }
      const byte = this.buf[this.pos];
      this.pos += 1;
      // The 10th byte of a 64-bit protobuf varint can only carry bit 63 (0x00 or 0x01).
      if (i === 9 && (byte & 0xfe) !== 0) {
        throw new OneKeyLocalError('Protobuf varint overflow');
      }
      result |= BigInt(byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) {
        return result;
      }
      shift += 7n;
    }
    throw new OneKeyLocalError('Protobuf varint overflow');
  }

  readInt32(): number {
    return Number(BigInt.asIntN(32, this.readVarintBigInt()));
  }

  readVarint(): number {
    const val = this.readVarintBigInt();
    if (val > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new OneKeyLocalError('Protobuf varint overflow');
    }
    return Number(val);
  }

  readBytes(): Uint8Array {
    const len = this.readVarint();
    if (len < 0 || this.pos + len > this.buf.length) {
      throw new OneKeyLocalError('Truncated protobuf length-delimited field');
    }
    const slice = this.buf.slice(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }

  readString(): string {
    const bytes = this.readBytes();
    return Buffer.from(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    ).toString('utf8');
  }

  skipField(wireType: number): void {
    switch (wireType) {
      case 0:
        this.readVarintBigInt();
        break;
      case 1:
        if (this.pos + 8 > this.buf.length) {
          throw new OneKeyLocalError('Truncated fixed64');
        }
        this.pos += 8;
        break;
      case 2:
        this.readBytes();
        break;
      case 5:
        if (this.pos + 4 > this.buf.length) {
          throw new OneKeyLocalError('Truncated fixed32');
        }
        this.pos += 4;
        break;
      default:
        throw new OneKeyLocalError(`Unsupported wire type: ${wireType}`);
    }
  }
}

function writeVarint(out: number[], value: number): void {
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}

function writeTag(out: number[], fieldNumber: number, wireType: number): void {
  writeVarint(out, (fieldNumber << 3) | wireType);
}

function writeBytesField(
  out: number[],
  fieldNumber: number,
  bytes: Uint8Array,
): void {
  writeTag(out, fieldNumber, 2);
  writeVarint(out, bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    out.push(bytes[i]);
  }
}

function writeStringField(
  out: number[],
  fieldNumber: number,
  str: string,
): void {
  const bytes = Buffer.from(str, 'utf8');
  writeBytesField(
    out,
    fieldNumber,
    new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  );
}

function writeVarintField(
  out: number[],
  fieldNumber: number,
  value: number,
): void {
  writeTag(out, fieldNumber, 0);
  writeVarint(out, value);
}

function normalizeIssuerAndAccount(
  rawIssuer: string,
  rawName: string,
): {
  issuer: string;
  account: string;
} {
  const trimmedIssuer = rawIssuer.trim();
  const trimmedName = rawName.trim();

  const colonIndex = trimmedName.indexOf(':');
  if (colonIndex > 0) {
    const prefix = trimmedName.slice(0, colonIndex).trim();
    const rest = trimmedName.slice(colonIndex + 1).trim();
    return {
      issuer: trimmedIssuer || prefix,
      account: rest || trimmedName,
    };
  }

  return {
    issuer: trimmedIssuer || trimmedName,
    account: trimmedName,
  };
}

function mapGoogleAlgorithm(algo: number): ITotpAlgorithm | null {
  switch (algo) {
    case GOOGLE_ALGO_UNSPECIFIED:
    case GOOGLE_ALGO_SHA1:
      return 'SHA1';
    case GOOGLE_ALGO_SHA256:
      return 'SHA256';
    case GOOGLE_ALGO_SHA512:
      return 'SHA512';
    default:
      return null;
  }
}

function toGoogleAlgorithm(algo: ITotpAlgorithm): number {
  switch (algo) {
    case 'SHA256':
      return GOOGLE_ALGO_SHA256;
    case 'SHA512':
      return GOOGLE_ALGO_SHA512;
    case 'SHA1':
    default:
      return GOOGLE_ALGO_SHA1;
  }
}

function mapGoogleDigits(digits: number): ITotpDigits | null {
  switch (digits) {
    case GOOGLE_DIGITS_UNSPECIFIED:
    case GOOGLE_DIGITS_SIX:
      return 6;
    case GOOGLE_DIGITS_EIGHT:
      return 8;
    default:
      return null;
  }
}

function toGoogleDigits(digits: ITotpDigits): number {
  return digits === 8 ? GOOGLE_DIGITS_EIGHT : GOOGLE_DIGITS_SIX;
}

function decodeBase64Payload(raw: string): Uint8Array | null {
  try {
    // Handle URL-safe base64 and '+' decoded as space in query strings.
    const normalized = raw
      .trim()
      .replace(/ /g, '+')
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    if (!normalized || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
      return null;
    }
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    const buf = Buffer.from(padded, 'base64');
    if (buf.length === 0) {
      return null;
    }
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } catch {
    return null;
  }
}

function parseGoogleMigrationOtpParameter(
  bytes: Uint8Array,
  batchEntryIndex: number,
):
  | { ok: true; account: IParsedTotpAccount }
  | { ok: false; code: ITotpQrParseErrorCode; message: string } {
  const reader = new ProtoReader(bytes);
  let secretBytes: Uint8Array | null = null;
  let name = '';
  let issuer = '';
  let rawAlgorithm = GOOGLE_ALGO_UNSPECIFIED;
  let rawDigits = GOOGLE_DIGITS_UNSPECIFIED;
  let rawType = GOOGLE_OTP_TYPE_UNSPECIFIED;

  try {
    while (!reader.eof) {
      const tag = reader.readVarint();
      const fieldNumber = tag >>> 3;
      const wireType = tag & 0x07;

      switch (fieldNumber) {
        case 1:
          if (wireType !== 2)
            throw new OneKeyLocalError('Invalid secret wire type');
          secretBytes = reader.readBytes();
          break;
        case 2:
          if (wireType !== 2)
            throw new OneKeyLocalError('Invalid name wire type');
          name = reader.readString();
          break;
        case 3:
          if (wireType !== 2)
            throw new OneKeyLocalError('Invalid issuer wire type');
          issuer = reader.readString();
          break;
        case 4:
          if (wireType !== 0)
            throw new OneKeyLocalError('Invalid algorithm wire type');
          rawAlgorithm = reader.readVarint();
          break;
        case 5:
          if (wireType !== 0)
            throw new OneKeyLocalError('Invalid digits wire type');
          rawDigits = reader.readVarint();
          break;
        case 6:
          if (wireType !== 0)
            throw new OneKeyLocalError('Invalid type wire type');
          rawType = reader.readVarint();
          break;
        case 7:
          if (wireType !== 0)
            throw new OneKeyLocalError('Invalid counter wire type');
          reader.readVarint();
          break;
        default:
          reader.skipField(wireType);
          break;
      }
    }
  } catch {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Malformed Google Authenticator migration entry.',
    };
  }

  if (
    rawType === GOOGLE_OTP_TYPE_HOTP ||
    (rawType !== GOOGLE_OTP_TYPE_UNSPECIFIED &&
      rawType !== GOOGLE_OTP_TYPE_TOTP)
  ) {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code: 'unsupported_entry',
      message: 'Contains unsupported OTP type (only TOTP is supported).',
    };
  }

  const algorithm = mapGoogleAlgorithm(rawAlgorithm);
  if (!algorithm) {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code: 'unsupported_entry',
      message: 'Contains unsupported TOTP hash algorithm.',
    };
  }

  const digits = mapGoogleDigits(rawDigits);
  if (!digits) {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code: 'unsupported_entry',
      message: 'Contains unsupported TOTP digit length.',
    };
  }

  if (
    !secretBytes ||
    secretBytes.length < TOTP_MIN_SECRET_BYTES ||
    secretBytes.length > TOTP_MAX_SECRET_BYTES
  ) {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code:
        secretBytes && secretBytes.length > 0
          ? 'unsupported_entry'
          : 'invalid_format',
      message: `TOTP secret key length must be between ${TOTP_MIN_SECRET_BYTES} and ${TOTP_MAX_SECRET_BYTES} bytes.`,
    };
  }

  const normalized = normalizeIssuerAndAccount(issuer, name);
  if (!normalized.issuer && !normalized.account) {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Missing account label and issuer.',
    };
  }

  return {
    ok: true,
    account: {
      batchEntryIndex,
      issuer: normalized.issuer,
      account: normalized.account,
      secretBytes,
      secretHex: bytesToHex(secretBytes),
      algorithm,
      digits,
      period: TOTP_DEFAULT_PERIOD,
    },
  };
}

function parseGoogleMigrationUri(uri: string): ITotpQrParseResult {
  const queryStart = uri.indexOf('?');
  if (queryStart < 0) {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Missing migration data query parameter.',
    };
  }

  const queryString = uri.slice(queryStart + 1);
  let rawData: string | null = null;
  for (const part of queryString.split('&')) {
    const eqIndex = part.indexOf('=');
    const key = eqIndex >= 0 ? part.slice(0, eqIndex) : part;
    if (key === 'data') {
      const encodedValue = eqIndex >= 0 ? part.slice(eqIndex + 1) : '';
      try {
        rawData = decodeURIComponent(encodedValue);
      } catch {
        return {
          ok: false,
          code: 'invalid_format',
          message: 'Invalid URL encoding in migration QR code.',
        };
      }
      break;
    }
  }

  if (!rawData) {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Missing migration data payload.',
    };
  }

  const payloadBytes = decodeBase64Payload(rawData);
  if (!payloadBytes) {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Invalid Base64 migration payload.',
    };
  }

  const reader = new ProtoReader(payloadBytes);
  const rawEntries: Uint8Array[] = [];
  let batchSize = 1;
  let batchIndex = 0;
  let batchId = 0;

  try {
    while (!reader.eof) {
      const tag = reader.readVarint();
      const fieldNumber = tag >>> 3;
      const wireType = tag & 0x07;

      switch (fieldNumber) {
        case 1:
          if (wireType !== 2)
            throw new OneKeyLocalError('Invalid otp_parameters wire type');
          rawEntries.push(reader.readBytes());
          break;
        case 2:
          if (wireType !== 0)
            throw new OneKeyLocalError('Invalid version wire type');
          reader.readInt32();
          break;
        case 3:
          if (wireType !== 0)
            throw new OneKeyLocalError('Invalid batch_size wire type');
          batchSize = reader.readInt32();
          break;
        case 4:
          if (wireType !== 0)
            throw new OneKeyLocalError('Invalid batch_index wire type');
          batchIndex = reader.readInt32();
          break;
        case 5:
          if (wireType !== 0)
            throw new OneKeyLocalError('Invalid batch_id wire type');
          batchId = reader.readInt32();
          break;
        default:
          reader.skipField(wireType);
          break;
      }
    }
  } catch {
    wipeUint8Array(payloadBytes);
    rawEntries.forEach(wipeUint8Array);
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Failed to decode migration protobuf payload.',
    };
  }

  wipeUint8Array(payloadBytes);

  if (
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > TOTP_DEFAULT_MAX_ACCOUNTS ||
    !Number.isInteger(batchIndex) ||
    batchIndex < 0 ||
    batchIndex >= batchSize
  ) {
    rawEntries.forEach(wipeUint8Array);
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Invalid multi-QR migration batch metadata.',
    };
  }

  if (rawEntries.length === 0) {
    return {
      ok: false,
      code: 'empty_accounts',
      message: 'No accounts found in migration QR code.',
    };
  }

  const accounts: IParsedTotpAccount[] = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const parsed = parseGoogleMigrationOtpParameter(rawEntries[i], i);
    wipeUint8Array(rawEntries[i]);
    if (!parsed.ok) {
      wipeParsedTotpAccounts(accounts);
      for (let j = i + 1; j < rawEntries.length; j += 1) {
        wipeUint8Array(rawEntries[j]);
      }
      return parsed;
    }
    accounts.push(parsed.account);
  }

  return {
    ok: true,
    source: 'google_migration',
    sourceLabel: 'Google Authenticator',
    accounts,
    batch: {
      batchId,
      batchSize,
      batchIndex,
    },
  };
}

function parseStandardOtpAuthUri(uri: string): ITotpQrParseResult {
  const withoutScheme = uri.slice('otpauth://'.length);
  const slashIndex = withoutScheme.indexOf('/');
  if (slashIndex < 0) {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Malformed otpauth URI.',
    };
  }

  const otpType = withoutScheme.slice(0, slashIndex).toLowerCase();
  if (otpType === 'hotp') {
    return {
      ok: false,
      code: 'unsupported_entry',
      message:
        'HOTP accounts are not supported. Only TOTP accounts can be imported.',
    };
  }
  if (otpType !== 'totp') {
    return {
      ok: false,
      code: 'unsupported_entry',
      message: `Unsupported OTP type: ${otpType}`,
    };
  }

  const rest = withoutScheme.slice(slashIndex + 1);
  const queryIndex = rest.indexOf('?');
  if (queryIndex < 0) {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Missing query parameters in otpauth URI.',
    };
  }

  let label: string;
  try {
    label = decodeURIComponent(rest.slice(0, queryIndex));
  } catch {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Invalid label encoding in otpauth URI.',
    };
  }

  const params = new Map<string, string>();
  for (const pair of rest.slice(queryIndex + 1).split('&')) {
    if (pair) {
      const eqIndex = pair.indexOf('=');
      const rawKey = eqIndex >= 0 ? pair.slice(0, eqIndex) : pair;
      const rawVal = eqIndex >= 0 ? pair.slice(eqIndex + 1) : '';
      try {
        params.set(
          decodeURIComponent(rawKey).toLowerCase(),
          decodeURIComponent(rawVal.replace(/\+/g, ' ')),
        );
      } catch {
        return {
          ok: false,
          code: 'invalid_format',
          message: 'Invalid query parameter encoding in otpauth URI.',
        };
      }
    }
  }

  const rawSecret = params.get('secret') ?? '';
  const secretBytes = decodeBase32(rawSecret);
  if (
    !secretBytes ||
    secretBytes.length < TOTP_MIN_SECRET_BYTES ||
    secretBytes.length > TOTP_MAX_SECRET_BYTES
  ) {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code: secretBytes ? 'unsupported_entry' : 'invalid_format',
      message: `TOTP secret key length must be between ${TOTP_MIN_SECRET_BYTES} and ${TOTP_MAX_SECRET_BYTES} bytes.`,
    };
  }

  const rawAlgo = (params.get('algorithm') ?? 'SHA1').trim().toUpperCase();
  let algorithm: ITotpAlgorithm;
  if (rawAlgo === 'SHA1' || rawAlgo === 'SHA-1') {
    algorithm = 'SHA1';
  } else if (rawAlgo === 'SHA256' || rawAlgo === 'SHA-256') {
    algorithm = 'SHA256';
  } else if (rawAlgo === 'SHA512' || rawAlgo === 'SHA-512') {
    algorithm = 'SHA512';
  } else {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code: 'unsupported_entry',
      message: `Unsupported TOTP algorithm: ${rawAlgo}`,
    };
  }

  const rawDigits = params.get('digits');
  let digits: ITotpDigits = 6;
  if (rawDigits !== undefined) {
    const parsedDigits = Number(rawDigits);
    if (parsedDigits === 6 || parsedDigits === 8) {
      digits = parsedDigits;
    } else {
      wipeUint8Array(secretBytes);
      return {
        ok: false,
        code: 'unsupported_entry',
        message: `Unsupported TOTP digits: ${rawDigits}`,
      };
    }
  }

  const rawPeriod = params.get('period');
  let period = TOTP_DEFAULT_PERIOD;
  if (rawPeriod !== undefined) {
    const parsedPeriod = Number(rawPeriod);
    if (
      !Number.isInteger(parsedPeriod) ||
      parsedPeriod <= 0 ||
      parsedPeriod > 3600
    ) {
      wipeUint8Array(secretBytes);
      return {
        ok: false,
        code: 'unsupported_entry',
        message: `Unsupported TOTP period: ${rawPeriod}`,
      };
    }
    period = parsedPeriod;
  }

  const normalized = normalizeIssuerAndAccount(
    params.get('issuer') ?? '',
    label,
  );
  if (!normalized.issuer && !normalized.account) {
    wipeUint8Array(secretBytes);
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Missing issuer and account label.',
    };
  }

  return {
    ok: true,
    source: 'otpauth_totp',
    sourceLabel: 'Authenticator QR',
    accounts: [
      {
        batchEntryIndex: 0,
        issuer: normalized.issuer,
        account: normalized.account,
        secretBytes,
        secretHex: bytesToHex(secretBytes),
        algorithm,
        digits,
        period,
      },
    ],
  };
}

/**
 * Parses a single static QR code from Google Authenticator (`otpauth-migration://offline?data=...`)
 * or a standard TOTP setup QR (`otpauth://totp/...`).
 *
 * Duplicate accounts are intentionally preserved (no deduplication, aligned with Google Authenticator).
 */
export function parseTotpMigrationQr(rawQrText: string): ITotpQrParseResult {
  const trimmed = typeof rawQrText === 'string' ? rawQrText.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      code: 'empty_input',
      message: 'Empty QR code.',
    };
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('otpauth-migration://')) {
    return parseGoogleMigrationUri(trimmed);
  }
  if (lower.startsWith('otpauth://')) {
    return parseStandardOtpAuthUri(trimmed);
  }

  return {
    ok: false,
    code: 'invalid_format',
    message: 'Unsupported QR code format.',
  };
}

function encodeOtpParameter(item: {
  issuer: string;
  account: string;
  secretBytes: Uint8Array;
  algorithm: ITotpAlgorithm;
  digits: ITotpDigits;
}): Uint8Array {
  const out: number[] = [];
  writeBytesField(out, 1, item.secretBytes);

  const label =
    item.issuer && item.account && !item.account.startsWith(`${item.issuer}:`)
      ? `${item.issuer}:${item.account}`
      : item.account || item.issuer;
  if (label) {
    writeStringField(out, 2, label);
  }
  if (item.issuer) {
    writeStringField(out, 3, item.issuer);
  }
  writeVarintField(out, 4, toGoogleAlgorithm(item.algorithm));
  writeVarintField(out, 5, toGoogleDigits(item.digits));
  writeVarintField(out, 6, GOOGLE_OTP_TYPE_TOTP);
  return new Uint8Array(out);
}

/**
 * Encodes selected exported TOTP accounts into a Google Authenticator compatible
 * `otpauth-migration://offline?data=...` URI (supports both single-QR and multi-QR shards).
 */
export function encodeGoogleAuthenticatorMigrationUri(
  accounts: ITotpExportSecretPayload[],
  options?: { batchId?: number; batchSize?: number; batchIndex?: number },
): string {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new OneKeyLocalError(
      'At least one TOTP account is required to encode a migration QR code.',
    );
  }

  const payloadOut: number[] = [];
  for (const item of accounts) {
    if (item.period !== undefined && item.period !== TOTP_DEFAULT_PERIOD) {
      throw new OneKeyLocalError(
        `Google Authenticator migration QR only supports ${TOTP_DEFAULT_PERIOD}-second TOTP periods (got ${item.period}s).`,
      );
    }
    const secretBytes = hexToBytes(item.secretHex);
    try {
      const entryBytes = encodeOtpParameter({
        issuer: item.issuer,
        account: item.account,
        secretBytes,
        algorithm: item.algorithm,
        digits: item.digits,
      });
      writeBytesField(payloadOut, 1, entryBytes);
      wipeUint8Array(entryBytes);
    } finally {
      wipeUint8Array(secretBytes);
    }
  }

  const batchSize =
    typeof options?.batchSize === 'number' && options.batchSize >= 1
      ? Math.floor(options.batchSize)
      : 1;
  const batchIndex =
    typeof options?.batchIndex === 'number' &&
    options.batchIndex >= 0 &&
    options.batchIndex < batchSize
      ? Math.floor(options.batchIndex)
      : 0;
  writeVarintField(payloadOut, 2, 1); // version = 1
  writeVarintField(payloadOut, 3, batchSize);
  writeVarintField(payloadOut, 4, batchIndex);
  const batchId =
    typeof options?.batchId === 'number'
      ? options.batchId >>> 0
      : Math.floor(Math.random() * 0x7f_ff_ff_ff);
  writeVarintField(payloadOut, 5, batchId);

  const payloadBytes = new Uint8Array(payloadOut);
  try {
    const base64 = Buffer.from(
      payloadBytes.buffer,
      payloadBytes.byteOffset,
      payloadBytes.byteLength,
    ).toString('base64');
    return `otpauth-migration://offline?data=${encodeURIComponent(base64)}`;
  } finally {
    wipeUint8Array(payloadBytes);
  }
}

/**
 * Encodes any number of exported TOTP accounts into 1..N Google Authenticator migration
 * QR URIs sharing one batch_id so every QR stays within scannable single-QR byte density.
 */
export function encodeGoogleAuthenticatorMigrationUris(
  accounts: ITotpExportSecretPayload[],
  options?: { batchId?: number; maxBytes?: number },
): string[] {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new OneKeyLocalError(
      'At least one TOTP account is required to encode a migration QR code.',
    );
  }

  const maxBytes = options?.maxBytes ?? MAX_EXPORT_QR_URI_BYTES;
  const batchId =
    typeof options?.batchId === 'number'
      ? options.batchId >>> 0
      : Math.floor(Math.random() * 0x7f_ff_ff_ff);

  const chunks: ITotpExportSecretPayload[][] = [];
  let current: ITotpExportSecretPayload[] = [];

  for (const item of accounts) {
    const candidate = [...current, item];
    const candidateUri = encodeGoogleAuthenticatorMigrationUri(candidate, {
      batchId,
      batchSize: Math.max(2, chunks.length + 1),
      batchIndex: chunks.length,
    });
    if (
      current.length > 0 &&
      measureExportQrUriBytes(candidateUri) > maxBytes
    ) {
      chunks.push(current);
      current = [item];
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }

  const totalShards = chunks.length;
  return chunks.map((chunk, idx) =>
    encodeGoogleAuthenticatorMigrationUri(chunk, {
      batchId,
      batchSize: totalShards,
      batchIndex: idx,
    }),
  );
}

export function measureExportQrUriBytes(uri: string): number {
  return Buffer.byteLength(uri, 'utf8');
}

/**
 * Estimates total serialized byte length and how many static migration QR codes
 * will be needed for the selected metadata entries.
 */
export function estimateExportQrBudget(
  accounts: Array<{
    issuer: string;
    account: string;
    algorithm?: ITotpAlgorithm;
    digits?: ITotpDigits;
    secretByteLength?: number;
  }>,
  maxBytes = MAX_EXPORT_QR_URI_BYTES,
): IExportQrBudgetEstimate {
  if (accounts.length === 0) {
    return {
      byteLength: 0,
      maxBytes,
      exceedsLimit: false,
      estimatedQrCount: 0,
    };
  }
  // Use the actual secret byte length when known; otherwise fall back to TOTP_MAX_SECRET_BYTES
  // (128 bytes) as a conservative upper bound across all supported TOTP key sizes.
  const sampleAccounts: ITotpExportSecretPayload[] = accounts.map(
    (item, idx) => {
      const secretBytes =
        typeof item.secretByteLength === 'number' &&
        Number.isFinite(item.secretByteLength) &&
        item.secretByteLength > 0
          ? Math.ceil(item.secretByteLength)
          : TOTP_MAX_SECRET_BYTES;
      return {
        recordId: idx,
        issuer: item.issuer,
        account: item.account,
        secretHex: '00'.repeat(secretBytes),
        algorithm: item.algorithm ?? 'SHA1',
        digits: item.digits ?? 6,
        period: TOTP_DEFAULT_PERIOD,
      };
    },
  );
  const sampleUri = encodeGoogleAuthenticatorMigrationUri(sampleAccounts, {
    batchId: 123_456_789,
  });
  const byteLength = Buffer.byteLength(sampleUri, 'utf8');
  const exceedsLimit = byteLength > maxBytes;
  const estimatedQrCount = exceedsLimit
    ? encodeGoogleAuthenticatorMigrationUris(sampleAccounts, {
        batchId: 123_456_789,
        maxBytes,
      }).length
    : 1;
  return {
    byteLength,
    maxBytes,
    exceedsLimit,
    estimatedQrCount,
  };
}
