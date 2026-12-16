// A signed provider message is kept for another try only while it has more
// than this left, so the request that carries it does not reach the provider
// after it expired
const REUSE_MARGIN_MS = 60 * 1000;

/** The provider's expiry as epoch milliseconds, when it can be read. */
export function parseEarnSignatureExpiry(expiredAt: string | undefined) {
  const value = expiredAt?.trim();
  if (!value) return undefined;
  if (/^[+-]?\d+(\.\d+)?$/.test(value)) {
    const time = Number(value);
    if (!(time > 0)) return undefined;
    // Unix time below 1e12 is in seconds: 1e12 ms is in 2001
    return time < 1e12 ? time * 1000 : time;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : undefined;
}

/** A signature without a readable expiry is used once (STK-10). */
export function isEarnSignatureReusable(
  expiredAt: string | undefined,
  now: number,
) {
  const expiry = parseEarnSignatureExpiry(expiredAt);
  return expiry !== undefined && now < expiry - REUSE_MARGIN_MS;
}
