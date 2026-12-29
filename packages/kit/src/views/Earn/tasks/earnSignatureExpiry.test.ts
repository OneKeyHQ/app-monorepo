import {
  isEarnSignatureReusable,
  parseEarnSignatureExpiry,
} from './earnSignatureExpiry';

const now = Date.UTC(2026, 11, 6, 12, 0, 0);

describe('parseEarnSignatureExpiry', () => {
  it('reads Unix seconds, milliseconds and dates', () => {
    expect(parseEarnSignatureExpiry(String(now / 1000))).toBe(now);
    expect(parseEarnSignatureExpiry(String(now))).toBe(now);
    expect(parseEarnSignatureExpiry(' 1765022400.5 ')).toBe(1_765_022_400_500);
    expect(parseEarnSignatureExpiry(new Date(now).toISOString())).toBe(now);
  });

  it('reads nothing from a missing or unreadable value', () => {
    expect(parseEarnSignatureExpiry(undefined)).toBeUndefined();
    expect(parseEarnSignatureExpiry('')).toBeUndefined();
    expect(parseEarnSignatureExpiry('soon')).toBeUndefined();
    expect(parseEarnSignatureExpiry('-5')).toBeUndefined();
  });
});

describe('isEarnSignatureReusable', () => {
  it('reuses a signature only while more than a minute is left', () => {
    expect(isEarnSignatureReusable(String(now / 1000 + 3600), now)).toBe(true);
    expect(isEarnSignatureReusable(String(now / 1000 + 61), now)).toBe(true);
    expect(isEarnSignatureReusable(String(now / 1000 + 60), now)).toBe(false);
    expect(isEarnSignatureReusable(String(now / 1000 - 1), now)).toBe(false);
  });

  it('uses a signature without a readable expiry once', () => {
    expect(isEarnSignatureReusable(undefined, now)).toBe(false);
    expect(isEarnSignatureReusable('never', now)).toBe(false);
  });
});
