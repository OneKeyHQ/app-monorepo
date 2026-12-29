import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

const MARKET_ROW_KEY_MAX_LENGTH = 256;

// Prefixes keep compact identities distinct from hashed long or padded inputs.
export function toMarketRowKey(raw: string) {
  if (raw === raw.trim() && raw.length <= MARKET_ROW_KEY_MAX_LENGTH - 2) {
    return `s:${raw}`;
  }
  return `h:${bytesToHex(sha256(raw))}`;
}
