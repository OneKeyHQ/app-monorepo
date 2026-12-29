import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

export function getTwapTokenKey(
  token?: Pick<ISwapToken, 'networkId' | 'contractAddress' | 'isNative'>,
) {
  if (!token?.networkId) return '';
  return [
    token.networkId,
    normalizeTokenContractAddress({
      networkId: token.networkId,
      contractAddress: token.contractAddress,
    }) ?? '',
    !!token.isNative,
  ].join(':');
}
