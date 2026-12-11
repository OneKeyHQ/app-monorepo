import { parseNetworkId } from '@onekeyhq/shared/src/utils/networkIdUtils';
import { isSuiNativeCoinType } from '@onekeyhq/shared/src/utils/tokenAddressUtils';

export function getCopyableMarketTokenAddress({
  address = '',
  isNative,
  networkId = '',
}: {
  address?: string;
  isNative?: boolean;
  networkId?: string;
}) {
  if (!isNative) return address;
  const { impl } = parseNetworkId({ networkId });
  return impl === 'sui' && isSuiNativeCoinType(address) ? address : '';
}
