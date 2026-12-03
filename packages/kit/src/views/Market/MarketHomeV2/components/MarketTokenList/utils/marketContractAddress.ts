import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import type { IMarketToken } from '../MarketTokenData';

export function getCopyableMarketTokenAddress({
  address,
  chainId,
  networkId,
  isNative,
}: Pick<IMarketToken, 'address' | 'chainId' | 'networkId' | 'isNative'>) {
  return isNative &&
    networkUtils.isEvmNetwork({ networkId: networkId || chainId })
    ? ''
    : address;
}
