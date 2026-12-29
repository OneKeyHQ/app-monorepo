import { useEffect, useSyncExternalStore } from 'react';

import { useMedia } from '@onekeyhq/components';
import {
  swapStockFundingSourceLoadingAtom,
  useSwapActions,
  useSwapContextData,
  useSwapStockFundingSourceLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  ESwapTabSwitchType,
  type ISwapNetwork,
} from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapNetworkReadyKey,
  isSwapNetworkCacheReadyForBasicList,
} from '../utils/swapNetworkCacheUtils';
import {
  getSwapTokenSelectorCacheEpoch,
  isSwapTokenSelectorAccountRemoved,
  subscribeSwapTokenSelectorCache,
  supportsSwapFullChainLists,
} from '../utils/swapTokenSelectorCacheUtils';

import type { useSwapAddressInfo } from './useSwapAccount';

type ISwapTokenSelectorPreloadAddressInfo = Pick<
  ReturnType<typeof useSwapAddressInfo>,
  'accountInfo' | 'isAddressInfoReady'
>;

type ISwapTokenSelectorPreloadParams = {
  enabled: boolean;
  fromAddressInfo: ISwapTokenSelectorPreloadAddressInfo;
  toAddressInfo: ISwapTokenSelectorPreloadAddressInfo;
  networks: ISwapNetwork[];
  swapType: ESwapTabSwitchType;
  currency: string;
};

export function useSwapTokenSelectorPreload({
  enabled,
  fromAddressInfo,
  toAddressInfo,
  networks,
  swapType,
  currency,
}: ISwapTokenSelectorPreloadParams) {
  const { gtMd } = useMedia();
  const { swapLoadAllNetworkTokenList } = useSwapActions().current;
  const { store } = useSwapContextData();
  // The full-chain preload competes with a stock funding source lookup for
  // the same balance requests, so it waits until that lookup settles.
  const [stockFundingSourceLoading] = useSwapStockFundingSourceLoadingAtom();
  const cacheEpoch = useSyncExternalStore(
    subscribeSwapTokenSelectorCache,
    getSwapTokenSelectorCacheEpoch,
    getSwapTokenSelectorCacheEpoch,
  );
  const fromAccountReady =
    fromAddressInfo.isAddressInfoReady && fromAddressInfo.accountInfo?.ready;
  const toAccountReady =
    toAddressInfo.isAddressInfoReady && toAddressInfo.accountInfo?.ready;
  const fromIndexedAccountId = fromAccountReady
    ? fromAddressInfo.accountInfo?.indexedAccount?.id
    : undefined;
  const fromOtherAccountId =
    fromAccountReady && !fromIndexedAccountId
      ? (fromAddressInfo.accountInfo?.account?.id ??
        fromAddressInfo.accountInfo?.dbAccount?.id)
      : undefined;
  const toIndexedAccountId = toAccountReady
    ? toAddressInfo.accountInfo?.indexedAccount?.id
    : undefined;
  const toOtherAccountId =
    toAccountReady && !toIndexedAccountId
      ? (toAddressInfo.accountInfo?.account?.id ??
        toAddressInfo.accountInfo?.dbAccount?.id)
      : undefined;
  const networkReadyKey = isSwapNetworkCacheReadyForBasicList(networks)
    ? buildSwapNetworkReadyKey(networks)
    : '';
  const isPreloadPlatformSupported = supportsSwapFullChainLists(gtMd);

  useEffect(() => {
    if (
      !enabled ||
      !isPreloadPlatformSupported ||
      swapType === ESwapTabSwitchType.STOCK ||
      !networkReadyKey ||
      stockFundingSourceLoading ||
      // The lookup may have started earlier in this same commit, after this
      // render read the atom.
      store?.get(swapStockFundingSourceLoadingAtom())
    ) {
      return;
    }
    const scopes = [
      [fromIndexedAccountId, fromOtherAccountId],
      [toIndexedAccountId, toOtherAccountId],
    ] as const;
    const requestedScopes = new Set<string>();
    for (const [indexedAccountId, otherAccountId] of scopes) {
      const scopeKey = JSON.stringify([indexedAccountId, otherAccountId]);
      if (
        (indexedAccountId || otherAccountId) &&
        !isSwapTokenSelectorAccountRemoved({
          indexedAccountId,
          accountId: otherAccountId,
        }) &&
        !requestedScopes.has(scopeKey)
      ) {
        requestedScopes.add(scopeKey);
        // Fresh snapshots suppress speculative requests; opening the modal or
        // invalidating transaction/identity data still revalidates the lists.
        void swapLoadAllNetworkTokenList(
          indexedAccountId,
          otherAccountId,
          false,
          currency,
          { policy: 'preload', fullChainLists: true },
        ).catch(() => undefined);
      }
    }
  }, [
    enabled,
    cacheEpoch,
    currency,
    fromIndexedAccountId,
    fromOtherAccountId,
    isPreloadPlatformSupported,
    networkReadyKey,
    stockFundingSourceLoading,
    store,
    swapLoadAllNetworkTokenList,
    swapType,
    toIndexedAccountId,
    toOtherAccountId,
  ]);
}
