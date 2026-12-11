import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { ArbitrumUSDC } from '@onekeyhq/shared/src/consts/addresses';
import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';
import { normalizeToEarnProvider } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import type { IEarnRouterPayToken } from '../pages/EarnRouter/earnRouter.utils';

export const USD_AI_OTHER_STRATEGY_LABEL = 'Other strategy';
export const USD_AI_OTHER_STRATEGY_SUBTITLE = 'USDC to sUSDai';
export const DEFAULT_ARBITRUM_USDC_LOGO =
  'https://uni.onekey-asset.com/static/token/usdc.png';

const PICKED_PAY_TOKEN_KEY = 'earn-pay-picked';

export function filterUSDaiOtherStrategyProtocols(
  items: IStakeProtocolListItem[],
): IStakeProtocolListItem[] {
  const arbitrumNetworkId = getNetworkIdsMap().arbitrum;
  return items.filter(
    (item) =>
      normalizeToEarnProvider(item.provider.name) === EEarnProviderEnum.USDai &&
      item.network.networkId === arbitrumNetworkId &&
      item.aprInfo?.button?.type !== 'redeem',
  );
}

export async function fetchUSDaiOtherStrategyProtocols({
  accountId,
  networkId,
}: {
  accountId?: string;
  networkId?: string;
}): Promise<IStakeProtocolListItem[]> {
  try {
    const { default: backgroundApiProxy } =
      await import('@onekeyhq/kit/src/background/instance/backgroundApiProxy');
    const items = await backgroundApiProxy.serviceStaking.getProtocolList({
      symbol: 'USDai',
      accountId,
      networkId,
      includeWithdrawOnly: false,
    });
    return filterUSDaiOtherStrategyProtocols(items);
  } catch {
    return [];
  }
}

export async function seedUsdcPayKeyForUSDai({
  accountId,
  indexedAccountId,
  usdcLogoURI,
}: {
  accountId?: string;
  indexedAccountId?: string;
  usdcLogoURI?: string;
}): Promise<string> {
  const arbitrumNetworkId = getNetworkIdsMap().arbitrum;
  const payerId = accountId || undefined;
  const pickerOwnerKey = indexedAccountId || payerId || '';
  const normalizedAddress = ArbitrumUSDC.toLowerCase();
  const key = `${PICKED_PAY_TOKEN_KEY}|${arbitrumNetworkId}|${normalizedAddress}${
    payerId ? `|${payerId}` : ''
  }`;
  const pickedUsdc: IEarnRouterPayToken = {
    key,
    token: {
      $key: key,
      address: ArbitrumUSDC,
      decimals: 6,
      isNative: false,
      logoURI: usdcLogoURI || DEFAULT_ARBITRUM_USDC_LOGO,
      name: 'USD Coin',
      symbol: 'USDC',
      networkId: arbitrumNetworkId,
    },
    networkId: arbitrumNetworkId,
    accountId: payerId,
    amount: '0',
    fiatValueUsd: '0',
    priceUsd: '0',
    isDepositToken: false,
  };
  if (pickerOwnerKey) {
    const { refreshPickedPayToken, rememberPickedPayTokenIfMissing } =
      await import('../pages/EarnRouter/EarnRouterPayWith');
    rememberPickedPayTokenIfMissing(
      arbitrumNetworkId,
      pickedUsdc,
      undefined,
      pickerOwnerKey,
    );
    if (payerId) {
      void refreshPickedPayToken({
        accountId: payerId,
        networkId: arbitrumNetworkId,
        item: pickedUsdc,
        pickerOwnerKey,
      });
    }
  }
  return pickedUsdc.key;
}
