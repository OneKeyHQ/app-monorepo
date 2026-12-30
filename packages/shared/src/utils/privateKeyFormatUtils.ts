// Check for common private key formats
const PRIVATE_KEY_PATTERNS = [
  /^0[xX][a-fA-F0-9]{64}$/, // Ethereum private key (hex with 0x prefix)
  /^[a-fA-F0-9]{64}$/, // Raw 32-byte hex private key
  /^[5KL][1-9A-HJ-NP-Za-km-z]{50,51}$/, // Bitcoin WIF format
  /^[a-fA-F0-9]{128}$/, // 64-byte extended key hex
];

export const checkPrivateKey = (text: string): boolean => {
  if (typeof text !== 'string' || text.length < 50) {
    return false;
  }
  return PRIVATE_KEY_PATTERNS.some((pattern) => pattern.test(text));
};

// The two 32-byte hex formats above. The same shape is public on some chains:
// an Aptos or Starknet address, a NEAR implicit account, a transaction hash.
export const isHex64KeyFormat = (text: string): boolean =>
  /^(?:0[xX])?[a-fA-F0-9]{64}$/.test(text);
