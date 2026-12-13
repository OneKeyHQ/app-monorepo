import { useMemo } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  EarnNavigation,
  canOpenEarnOffersPanel,
} from '@onekeyhq/kit/src/views/Earn/earnUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IMarketAssetDetailData } from '@onekeyhq/shared/types/market';
import type {
  IRecommendAsset,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import { useMarketDetailDisplayData } from './useMarketDetailDisplayData';

function normalizeIdentity(value?: string) {
  return value?.trim().toLowerCase() ?? '';
}

export function findTopCoinsEarnAsset({
  assets,
  symbol,
}: {
  assets: IRecommendAsset[];
  symbol?: string;
}) {
  const normalizedSymbol = normalizeIdentity(symbol);
  const exactMatch = assets.find(
    (asset) => normalizeIdentity(asset.symbol) === normalizedSymbol,
  );
  if (exactMatch) {
    return exactMatch;
  }
  if (normalizedSymbol === 'eth') {
    return assets.find((asset) => normalizeIdentity(asset.symbol) === 'weth');
  }
  return undefined;
}

// The Market details Earn button opens Earn as the token page's block and
// Market's Earn action do (PHONE-BUILD-PLAN §5 Q4): on the token's protocols
// on every network, through EarnNavigation.openEarnForToken. It reads them
// without an account, as the button opened Earn before: unlike Market's Earn
// action it creates no address and shows no account selector first
export async function openTopCoinsEarn({
  navigation,
  earnAsset,
  useOffersPanel,
}: {
  navigation: IAppNavigation;
  earnAsset: IRecommendAsset;
  useOffersPanel?: boolean;
}) {
  const earnProtocol = earnAsset.protocols[0];
  if (!earnProtocol) {
    return;
  }
  const offersPanelEnabled = useOffersPanel ?? canOpenEarnOffersPanel();
  if (!offersPanelEnabled) {
    await EarnNavigation.pushToEarnProtocolDetails(navigation, {
      networkId: earnProtocol.networkId,
      symbol: earnAsset.symbol,
      provider: earnProtocol.provider,
      vault: earnUtils.shouldSendEarnProtocolVault({
        providerName: earnProtocol.provider,
      })
        ? earnProtocol.vault
        : undefined,
      logoURI: earnAsset.logoURI,
    });
    return;
  }
  const { networkId } = earnProtocol;
  const protocolList = await backgroundApiProxy.serviceStaking
    .getProtocolList({
      symbol: earnAsset.symbol,
      networkId,
      includeWithdrawOnly: true,
    })
    .catch((): IStakeProtocolListItem[] => []);
  if (!protocolList.length) {
    // An unread list: a recommendation is a token Earn's home takes deposits
    // for, and the panel reads its offers itself
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: earnAsset.symbol,
      networkId,
      logoURI: earnAsset.logoURI,
      allNetworks: true,
    });
    return;
  }
  await EarnNavigation.openEarnForToken(navigation, {
    symbol: earnAsset.symbol,
    logoURI: earnAsset.logoURI,
    protocolList,
    allNetworks: protocolList.length > 1,
    useOffersPanel: true,
  });
}

export function useTopCoinsDetail(assetDetail?: IMarketAssetDetailData) {
  const { tokenDetail } = useMarketDetailDisplayData();
  const symbol = tokenDetail?.symbol;

  const { result: earnAssets = [] } = usePromiseResult<IRecommendAsset[]>(
    async () => {
      if (!symbol) {
        return [];
      }
      const response =
        await backgroundApiProxy.serviceStaking.fetchAllNetworkAssetsV2();
      return response?.tokens ?? [];
    },
    [symbol],
    {
      checkIsFocused: false,
      initResult: [],
    },
  );

  const assetSymbol = assetDetail?.asset.symbol ?? symbol;
  const earnAsset = useMemo(
    () => findTopCoinsEarnAsset({ assets: earnAssets, symbol: assetSymbol }),
    [assetSymbol, earnAssets],
  );

  return {
    earnAsset,
  };
}
