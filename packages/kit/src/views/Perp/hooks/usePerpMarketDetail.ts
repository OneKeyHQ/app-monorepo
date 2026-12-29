import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IFundingHistoryRecord } from '@onekeyhq/shared/types/hyperliquid/sdk';
import type {
  IPerpAssetMetaAssetType,
  IPerpsAssetMetaMap,
} from '@onekeyhq/shared/types/hyperliquid/types';
import type { IMarketTokenDetail } from '@onekeyhq/shared/types/market';
import type { IMarketStockDetail } from '@onekeyhq/shared/types/marketV2';

import { loadPerpsCachedData } from '../utils/perpsCachedData';

export type IPerpFundingHistoryRange = '24h' | '7d' | '30d' | '90d';

export type IPerpResolvedMarketDetail = {
  assetMetaKey: string;
  assetId: string;
  assetType?: IPerpAssetMetaAssetType;
  localizedMessage?: string;
  detail?: IMarketTokenDetail;
  stockDetail?: IMarketStockDetail;
};

function addPerpAssetMetaLookupCandidate(
  candidateSet: Set<string>,
  value?: string,
) {
  const trimmedValue = value?.trim();
  if (!trimmedValue) {
    return;
  }

  candidateSet.add(trimmedValue);
}

function buildPerpAssetMetaLookupKeys({
  coin,
  displayName,
}: {
  coin?: string;
  displayName?: string;
}) {
  const candidateSet = new Set<string>();

  // Full coin first: the first hit wins, so a bare-symbol entry would otherwise
  // shadow a dex-scoped one and hand `para:STX` (Seagate) the main DEX `STX`
  // (Stacks) metadata. Bare stays as the fallback, which keeps every existing
  // prefix-free config entry working for sub-DEX assets that need no override.
  [coin, displayName].forEach((value) => {
    addPerpAssetMetaLookupCandidate(candidateSet, value);
  });

  return [...candidateSet];
}

function resolvePerpAssetMeta({
  assetMetaMap,
  lookupKeys,
}: {
  assetMetaMap?: IPerpsAssetMetaMap;
  lookupKeys: string[];
}) {
  if (!assetMetaMap || !lookupKeys.length) {
    return undefined;
  }

  for (const lookupKey of lookupKeys) {
    if (Object.prototype.hasOwnProperty.call(assetMetaMap, lookupKey)) {
      const meta = assetMetaMap[lookupKey];
      return meta?.assetId ? { key: lookupKey, meta } : undefined;
    }
  }

  const assetMetaEntries = Object.entries(assetMetaMap);
  for (const lookupKey of lookupKeys) {
    const normalizedLookupKey = lookupKey.toLowerCase();
    const matchedEntry = assetMetaEntries.find(
      ([assetKey]) => assetKey.toLowerCase() === normalizedLookupKey,
    );
    if (matchedEntry?.[1]?.assetId) {
      const [key, meta] = matchedEntry;
      return { key, meta };
    }
  }

  return undefined;
}

export async function resolvePerpMarketDetail({
  coin,
  displayName,
}: {
  coin?: string;
  displayName?: string;
}): Promise<IPerpResolvedMarketDetail | undefined> {
  const lookupKeys = buildPerpAssetMetaLookupKeys({ coin, displayName });

  if (!lookupKeys.length) {
    return undefined;
  }

  const assetMetaMap =
    await backgroundApiProxy.serviceHyperliquid.getPerpsAssetMetaMap();
  const resolvedAssetMeta = resolvePerpAssetMeta({
    assetMetaMap,
    lookupKeys,
  });

  if (!resolvedAssetMeta) {
    return undefined;
  }

  const localizedMessage =
    resolvedAssetMeta.meta.localizedMessage || resolvedAssetMeta.meta.message;
  let detail: IMarketTokenDetail | undefined;
  let stockDetail: IMarketStockDetail | undefined;

  if (resolvedAssetMeta.meta.assetType === 'stock') {
    try {
      stockDetail =
        await backgroundApiProxy.serviceMarketV2.fetchMarketStockByTicker(
          resolvedAssetMeta.meta.assetId,
        );
    } catch (error) {
      if (!localizedMessage) {
        throw error;
      }
    }
  } else if (resolvedAssetMeta.meta.assetType !== 'non_coingecko') {
    // Legacy cached configs only have assetId, so they continue using CoinGecko.
    try {
      detail = await backgroundApiProxy.serviceMarket.fetchMarketTokenDetail(
        resolvedAssetMeta.meta.assetId,
      );
    } catch (error) {
      if (!localizedMessage) {
        throw error;
      }
    }
  }

  return {
    assetMetaKey: resolvedAssetMeta.key,
    assetId: resolvedAssetMeta.meta.assetId,
    assetType: resolvedAssetMeta.meta.assetType,
    localizedMessage,
    detail,
    stockDetail,
  };
}

function getFundingRangeStart(range: IPerpFundingHistoryRange) {
  const now = Date.now();
  if (range === '7d') {
    return now - 7 * 24 * 60 * 60 * 1000;
  }
  if (range === '30d') {
    return now - 30 * 24 * 60 * 60 * 1000;
  }
  if (range === '90d') {
    return now - 90 * 24 * 60 * 60 * 1000;
  }
  return now - 24 * 60 * 60 * 1000;
}

export function usePerpFundingHistory(
  coin: string | undefined,
  range: IPerpFundingHistoryRange,
) {
  return usePromiseResult<IFundingHistoryRecord[]>(
    async () => {
      if (!coin) {
        return [];
      }
      return backgroundApiProxy.serviceHyperliquid.getPerpFundingHistory({
        coin,
        startTime: getFundingRangeStart(range),
        endTime: Date.now(),
      });
    },
    [coin, range],
    {
      watchLoading: true,
      pollingInterval: coin ? 60 * 1000 : undefined,
      initResult: [],
      undefinedResultIfError: true,
    },
  );
}

export function usePerpResolvedMarketDetail(params: {
  coin?: string;
  displayName?: string;
}) {
  const { coin, displayName } = params;
  const { locale } = useIntl();
  const [settings] = useSettingsPersistAtom();
  const currency = settings.currencyInfo.id;
  const swrKey =
    coin || displayName
      ? `perpsMarketDetail:v1:${JSON.stringify([coin, displayName, locale, currency])}`
      : undefined;

  return usePromiseResult<IPerpResolvedMarketDetail | undefined>(
    () =>
      loadPerpsCachedData(swrKey, () =>
        resolvePerpMarketDetail({ coin, displayName }),
      ),
    [coin, displayName, swrKey],
    {
      watchLoading: true,
      undefinedResultIfError: true,
      swrKey,
      swrShouldPersist: (result) => Boolean(result),
    },
  );
}
