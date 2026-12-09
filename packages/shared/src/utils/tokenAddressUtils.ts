import { parseNetworkId } from './networkIdUtils';

export function isSuiNativeCoinType(address: string) {
  return /^0x0{0,63}2::sui::SUI$/.test(address);
}

export function isAptosNativeCoinType(address: string) {
  return /^0x0{0,63}1::aptos_coin::AptosCoin$/.test(address);
}

export const caseSensitiveNetworkImpl = [
  'sol',
  'stc',
  'tron',
  'aptos',
  'sui',
  'ton',
];

export function normalizeTokenContractAddress({
  networkId,
  contractAddress,
}: {
  networkId: string;
  contractAddress: string | undefined;
}): string | undefined {
  const { impl } = parseNetworkId({ networkId });
  return caseSensitiveNetworkImpl.includes(impl)
    ? contractAddress
    : contractAddress?.toLowerCase();
}

export function isNativeTokenContractAddress({
  networkId,
  contractAddress,
  nativeTokenAddress,
}: {
  networkId: string;
  contractAddress: string | undefined;
  nativeTokenAddress?: string;
}): boolean {
  if (!contractAddress) {
    return true;
  }
  if (
    isSuiNativeCoinType(contractAddress) ||
    isAptosNativeCoinType(contractAddress)
  ) {
    return true;
  }
  if (!nativeTokenAddress) {
    return false;
  }
  return (
    normalizeTokenContractAddress({ networkId, contractAddress }) ===
    normalizeTokenContractAddress({
      networkId,
      contractAddress: nativeTokenAddress,
    })
  );
}
