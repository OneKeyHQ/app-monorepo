import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ArbitrumUSDC,
  ArbitrumUSDai,
} from '@onekeyhq/shared/src/consts/addresses';
import type { IEarnPayWithToken } from '@onekeyhq/shared/src/routes';
import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';
import { normalizeToEarnProvider } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

export const USD_AI_OTHER_STRATEGY_LABEL = 'Other strategy';
export const USD_AI_OTHER_STRATEGY_SUBTITLE = 'USDC to sUSDai';
export const USD_AI_STRATEGY_KIND = 'usdai-usdc' as const;
export const DEFAULT_ARBITRUM_USDC_LOGO =
  'https://uni.onekey-asset.com/static/token/usdc.png';

// Navigation carries a token preference only. Resolve the payer at the destination.
export const USD_AI_USDC_PAY_KEY = 'usdai-usdc';

export function buildUSDaiStrategyOfferKey(key: string): string {
  return `strategy:${USD_AI_STRATEGY_KIND}:${key}`;
}

// Interim localized copy until strategy translation keys land via onekey-i18n
// sync (OK-70861, OK-70862).
export function getUSDaiStrategyCopy(locale?: string): {
  strategyBadge: string;
  cardBadge: string;
  subtitle: string;
} {
  const normalized = (locale ?? '').trim();
  if (/^zh-(hk|tw|mo|hant)/i.test(normalized)) {
    return {
      strategyBadge: '策略',
      cardBadge: 'USDai 策略',
      subtitle: 'USDC 兌換為 sUSDai',
    };
  }
  if (/^zh/i.test(normalized)) {
    return {
      strategyBadge: '策略',
      cardBadge: 'USDai 策略',
      subtitle: 'USDC 兑换为 sUSDai',
    };
  }
  return {
    strategyBadge: 'Strategy',
    cardBadge: 'USDai Strategy',
    subtitle: USD_AI_OTHER_STRATEGY_SUBTITLE,
  };
}

export function getUSDaiPaymentToken({
  networkId,
  address,
  isNative,
}: {
  networkId?: string;
  address?: string;
  isNative?: boolean;
}): 'USDC' | 'USDai' | undefined {
  if (networkId !== getNetworkIdsMap().arbitrum || isNative || !address) {
    return undefined;
  }
  const token = address.toLowerCase();
  if (token === ArbitrumUSDC.toLowerCase()) return 'USDC';
  if (token === ArbitrumUSDai.toLowerCase()) return 'USDai';
  return undefined;
}

export function getUSDaiUsdcToken(): IEarnPayWithToken {
  return {
    networkId: getNetworkIdsMap().arbitrum,
    contractAddress: ArbitrumUSDC,
    decimals: 6,
    isNative: false,
    symbol: 'USDC',
    name: 'USD Coin',
    logoURI: DEFAULT_ARBITRUM_USDC_LOGO,
  };
}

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
