/* cspell:ignore JBSWY DPEHPK */
import { Buffer } from 'buffer';

import {
  MAX_EXPORT_QR_URI_BYTES,
  TOTP_MAX_SECRET_BYTES,
  bytesToHex,
  decodeBase32,
  encodeGoogleAuthenticatorMigrationUri,
  encodeGoogleAuthenticatorMigrationUris,
  estimateExportQrBudget,
  measureExportQrUriBytes,
  parseTotpMigrationQr,
  wipeParsedTotpAccounts,
} from './totpMigrationUtils';

function buildMultiBatchGoogleMigrationUri(
  batchSize: number,
  batchIndex: number,
): string {
  // Minimal valid payload with one entry + custom batch_size / batch_index
  const singleUri = encodeGoogleAuthenticatorMigrationUri(
    [
      {
        recordId: 1,
        issuer: 'Google',
        account: 'alex@example.com',
        secretHex: '48656c6c6f21deadbeef',
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      },
    ],
    { batchId: 42 },
  );
  const data = decodeURIComponent(singleUri.split('data=')[1]);
  const bytes = Array.from(Buffer.from(data, 'base64'));
  // Append trailing protobuf fields (last value wins in proto2/3): field 3 (batch_size), field 4 (batch_index)
  bytes.push((3 << 3) | 0, batchSize);
  bytes.push((4 << 3) | 0, batchIndex);
  return `otpauth-migration://offline?data=${encodeURIComponent(
    Buffer.from(bytes).toString('base64'),
  )}`;
}

describe('totpMigrationUtils', () => {
  it('decodes RFC 4648 Base32 secrets with case-insensitivity and optional padding', () => {
    // "Hello!\xDE\xAD\xBE\xEF" -> JBSWY3DPEHPK3PXP
    const bytes = decodeBase32('jbsw y3dp-ehpk 3pxp');
    expect(bytes).not.toBeNull();
    expect(bytesToHex(bytes!)).toBe('48656c6c6f21deadbeef');
    expect(decodeBase32('INVALID*BASE32!')).toBeNull();
  });

  it('parses standard otpauth://totp URI and rejects HOTP or unsupported parameters', () => {
    const res = parseTotpMigrationQr(
      'otpauth://totp/GitHub:alex-dev?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA256&digits=8&period=30',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.source).toBe('otpauth_totp');
      expect(res.accounts).toHaveLength(1);
      expect(res.accounts[0]).toMatchObject({
        issuer: 'GitHub',
        account: 'alex-dev',
        secretHex: '48656c6c6f21deadbeef',
        algorithm: 'SHA256',
        digits: 8,
        period: 30,
      });
    }

    const hotpRes = parseTotpMigrationQr(
      'otpauth://hotp/Example:user?secret=JBSWY3DPEHPK3PXP&counter=1',
    );
    expect(hotpRes).toMatchObject({ ok: false, code: 'unsupported_entry' });

    const md5Res = parseTotpMigrationQr(
      'otpauth://totp/Example:user?secret=JBSWY3DPEHPK3PXP&algorithm=MD5',
    );
    expect(md5Res).toMatchObject({ ok: false, code: 'unsupported_entry' });

    // Firmware requires 10..128 byte secrets ("JBSWY3DP" decodes to only 5 bytes).
    const shortSecretRes = parseTotpMigrationQr(
      'otpauth://totp/Example:user?secret=JBSWY3DP',
    );
    expect(shortSecretRes).toMatchObject({
      ok: false,
      code: 'unsupported_entry',
    });
  });

  it('round-trips Google Authenticator migration QR while preserving duplicate entries (no deduplication)', () => {
    const uri = encodeGoogleAuthenticatorMigrationUri(
      [
        {
          recordId: 1,
          issuer: 'Google',
          account: 'work@example.com',
          secretHex: '11223344556677889900',
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
        },
        {
          recordId: 2,
          issuer: 'Google',
          account: 'work@example.com',
          secretHex: '11223344556677889900',
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
        },
        {
          recordId: 3,
          issuer: 'Binance',
          account: 'trader@example.com',
          secretHex: 'aabbccddeeff00112233',
          algorithm: 'SHA512',
          digits: 8,
          period: 30,
        },
      ],
      { batchId: 777 },
    );

    expect(uri.startsWith('otpauth-migration://offline?data=')).toBe(true);

    const parsed = parseTotpMigrationQr(uri);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.source).toBe('google_migration');
      expect(parsed.sourceLabel).toBe('Google Authenticator');
      expect(parsed.accounts).toHaveLength(3);
      // Duplicate entries must NOT be deduplicated.
      expect(parsed.accounts[0]).toMatchObject({
        issuer: 'Google',
        account: 'work@example.com',
        secretHex: '11223344556677889900',
        algorithm: 'SHA1',
        digits: 6,
      });
      expect(parsed.accounts[1]).toMatchObject({
        issuer: 'Google',
        account: 'work@example.com',
        secretHex: '11223344556677889900',
      });
      expect(parsed.accounts[2]).toMatchObject({
        issuer: 'Binance',
        account: 'trader@example.com',
        secretHex: 'aabbccddeeff00112233',
        algorithm: 'SHA512',
        digits: 8,
      });

      const firstSecretRef = parsed.accounts[0].secretBytes;
      wipeParsedTotpAccounts(parsed.accounts);
      expect(parsed.accounts).toHaveLength(0);
      expect(Array.from(firstSecretRef).every((b) => b === 0)).toBe(true);
    }
  });

  it('parses and encodes multi-QR Google migration batches with shared batchId and ordered shards', () => {
    const splitUri = buildMultiBatchGoogleMigrationUri(2, 1);
    const parsed = parseTotpMigrationQr(splitUri);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.batch).toEqual({
        batchId: 42,
        batchSize: 2,
        batchIndex: 1,
      });
      expect(parsed.accounts).toHaveLength(1);
    }

    // Encode 25 long-named accounts into multiple scannable QR shards
    const manyAccounts = Array.from({ length: 25 }, (_, i) => ({
      recordId: i,
      issuer: `EnterpriseServiceProvider-${i}`,
      account: `very.long.user.email.address.${i}@corp.example.com`,
      secretHex: '48656c6c6f21deadbeef00112233445566778899',
      algorithm: 'SHA1' as const,
      digits: 6 as const,
      period: 30,
    }));
    const uris = encodeGoogleAuthenticatorMigrationUris(manyAccounts, {
      batchId: 9001,
    });
    expect(uris.length).toBeGreaterThan(1);

    const reassembled: Array<{ issuer: string; account: string }> = [];
    uris.forEach((uri, idx) => {
      expect(measureExportQrUriBytes(uri)).toBeLessThanOrEqual(
        MAX_EXPORT_QR_URI_BYTES,
      );
      const shard = parseTotpMigrationQr(uri);
      expect(shard.ok).toBe(true);
      if (shard.ok) {
        expect(shard.batch).toEqual({
          batchId: 9001,
          batchSize: uris.length,
          batchIndex: idx,
        });
        for (const acc of shard.accounts) {
          reassembled.push({ issuer: acc.issuer, account: acc.account });
        }
      }
    });
    expect(reassembled).toHaveLength(25);
    expect(reassembled[0].issuer).toBe('EnterpriseServiceProvider-0');
    expect(reassembled[24].issuer).toBe('EnterpriseServiceProvider-24');
  });

  it('estimates multi-QR shard count accurately', () => {
    const small = estimateExportQrBudget([
      { issuer: 'Google', account: 'a@example.com' },
      { issuer: 'GitHub', account: 'dev' },
    ]);
    expect(small.exceedsLimit).toBe(false);
    expect(small.estimatedQrCount).toBe(1);
    expect(small.byteLength).toBeGreaterThan(0);

    const oversized = estimateExportQrBudget(
      Array.from({ length: 25 }, (_, i) => ({
        issuer: `EnterpriseServiceProvider-${i}`,
        account: `very.long.user.email.address.${i}@corp.example.com`,
      })),
    );
    expect(oversized.maxBytes).toBe(MAX_EXPORT_QR_URI_BYTES);
    expect(oversized.exceedsLimit).toBe(true);
    expect(oversized.estimatedQrCount).toBeGreaterThan(1);
  });

  it('rejects non-30s custom periods when encoding Google Authenticator migration QR', () => {
    expect(() =>
      encodeGoogleAuthenticatorMigrationUri([
        {
          recordId: 1,
          issuer: 'CustomPeriod',
          account: 'user@example.com',
          secretHex: '48656c6c6f21deadbeef',
          algorithm: 'SHA1',
          digits: 6,
          period: 60,
        },
      ]),
    ).toThrow(/30-second/);
  });

  it('decodes Google Authenticator migration payloads with negative signed int32 batch_id (10-byte varint)', () => {
    // Helper to encode a signed int32 as standard protobuf 10-byte two's-complement 64-bit varint.
    const encodeSignedInt32Varint = (val: number): number[] => {
      let u = BigInt.asUintN(64, BigInt(val));
      const out: number[] = [];
      while (u >= 0x80n) {
        out.push(Number((u & 0x7fn) | 0x80n));
        u >>= 7n;
      }
      out.push(Number(u));
      return out;
    };

    const buildMigrationPayloadWithBatchId = (
      batchId: number,
      batchSize = 2,
      batchIndex = 0,
    ): string => {
      const secretBytes = Buffer.from('48656c6c6f21deadbeef', 'hex');
      const nameBytes = Buffer.from('alice@example.com', 'utf8');
      const issuerBytes = Buffer.from('GoogleAuth', 'utf8');
      const otpEntry = [
        0x0a,
        secretBytes.length,
        ...secretBytes,
        0x12,
        nameBytes.length,
        ...nameBytes,
        0x1a,
        issuerBytes.length,
        ...issuerBytes,
        0x20,
        1, // SHA1
        0x28,
        1, // 6 digits
        0x30,
        2, // TOTP
      ];
      const payload = Uint8Array.from([
        0x0a,
        otpEntry.length,
        ...otpEntry,
        0x10,
        1, // version = 1
        0x18,
        batchSize,
        0x20,
        batchIndex,
        0x28, // field 5 = batch_id (wireType 0)
        ...encodeSignedInt32Varint(batchId),
      ]);
      const data = encodeURIComponent(Buffer.from(payload).toString('base64'));
      return `otpauth-migration://offline?data=${data}`;
    };

    const negUriA = buildMigrationPayloadWithBatchId(-123_456_789, 2, 0);
    const parsedA = parseTotpMigrationQr(negUriA);
    expect(parsedA.ok).toBe(true);
    if (parsedA.ok) {
      expect(parsedA.source).toBe('google_migration');
      expect(parsedA.batch).toEqual({
        batchId: -123_456_789,
        batchSize: 2,
        batchIndex: 0,
      });
      expect(parsedA.accounts).toHaveLength(1);
      expect(parsedA.accounts[0].issuer).toBe('GoogleAuth');
    }

    const negUriMin = buildMigrationPayloadWithBatchId(-1, 1, 0);
    const parsedMin = parseTotpMigrationQr(negUriMin);
    expect(parsedMin.ok).toBe(true);
    if (parsedMin.ok) {
      expect(parsedMin.batch?.batchId).toBe(-1);
    }
  });

  it('uses TOTP_MAX_SECRET_BYTES as conservative upper bound in estimateExportQrBudget and honors explicit secretByteLength', () => {
    const sixteenShortLabelAccounts = Array.from({ length: 16 }, () => ({
      issuer: 'A',
      account: 'a',
      algorithm: 'SHA512' as const,
      digits: 6 as const,
    }));

    const upperBoundBudget = estimateExportQrBudget(sixteenShortLabelAccounts);
    expect(upperBoundBudget.exceedsLimit).toBe(true);
    expect(upperBoundBudget.byteLength).toBeGreaterThan(
      MAX_EXPORT_QR_URI_BYTES,
    );
    expect(upperBoundBudget.estimatedQrCount).toBeGreaterThan(1);

    const maxSecretHex = 'ab'.repeat(TOTP_MAX_SECRET_BYTES);
    const actualMaxSecretPayloads = sixteenShortLabelAccounts.map(
      (item, idx) => ({
        recordId: idx,
        issuer: item.issuer,
        account: item.account,
        secretHex: maxSecretHex,
        algorithm: item.algorithm,
        digits: item.digits,
        period: 30,
      }),
    );
    const singleRealUri = encodeGoogleAuthenticatorMigrationUri(
      actualMaxSecretPayloads,
      { batchId: 123_456_789 },
    );
    expect(upperBoundBudget.byteLength).toBeGreaterThanOrEqual(
      measureExportQrUriBytes(singleRealUri) - 32,
    );

    const shardedUris = encodeGoogleAuthenticatorMigrationUris(
      actualMaxSecretPayloads,
      { batchId: 123_456_789 },
    );
    expect(shardedUris.length).toBeGreaterThan(1);
    for (const uri of shardedUris) {
      expect(measureExportQrUriBytes(uri)).toBeLessThanOrEqual(
        MAX_EXPORT_QR_URI_BYTES,
      );
    }

    const explicitShortSecretBudget = estimateExportQrBudget(
      sixteenShortLabelAccounts.map((item) => ({
        ...item,
        secretByteLength: 20,
      })),
    );
    expect(explicitShortSecretBudget.exceedsLimit).toBe(false);
    expect(explicitShortSecretBudget.estimatedQrCount).toBe(1);
  });
});
