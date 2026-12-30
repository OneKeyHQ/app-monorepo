export function checkIsEmptyData(data?: string) {
  return !data || data === '0x';
}

// On Sepolia, EIP-2780 and EIP-8037 charge 12,000 + 7,816 for a self-revocation.
// This is a floor only. The server quote can also include L1 data costs.
export function getEip7702RevocationMinGas(chainId: string) {
  return chainId === '11155111' ? 19_816 : 46_000;
}
