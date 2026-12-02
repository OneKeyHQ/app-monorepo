import { useCallback, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { hasTradePositionBalance } from '@onekeyhq/kit/src/views/Swap/utils/tradePositionUtils';
import { localWalletBalanceUnavailableError } from '@onekeyhq/kit-bg/src/vaults/localWallet/tokenList';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  IMarketAccountPortfolioDisplayItem,
  IMarketTokenDetail,
} from '@onekeyhq/shared/types/marketV2';

interface IUsePortfolioDataProps {
  tokenAddress: string;
  networkId: string;
  accountAddress?: string;
  accountId?: string;
  tokenDetail?: Pick<IMarketTokenDetail, 'networkId' | 'address' | 'price'>;
  xpub?: string;
  isStock?: boolean;
}

type IScopedPortfolioData = {
  list: IMarketAccountPortfolioDisplayItem[];
  networkId: string;
  tokenAddress: string;
  accountAddress?: string;
  localAccountId?: string;
};

async function getLocalXmrPositions({
  accountId,
  accountAddress,
  networkId,
}: {
  accountId: string;
  accountAddress: string;
  networkId: string;
}): Promise<IMarketAccountPortfolioDisplayItem[]> {
  const params = { accountId, networkId };
  const privacyChain = backgroundApiProxy.servicePrivacyChain;
  const balance = await privacyChain.getLocalWalletAccountBalance(params);
  const amount = balance?.totalParsed;
  if (amount === undefined || amount === '') {
    const state = await privacyChain.getLocalWalletAccountState(params);
    if (!state.enabled && !state.paused && !state.pendingOperation) return [];
    throw localWalletBalanceUnavailableError('xmr');
  }
  if (!hasTradePositionBalance(amount)) return [];
  return [
    {
      accountAddress,
      networkId,
      tokenAddress: '',
      symbol: presetNetworksMap.xmr.symbol,
      amount,
      tokenPrice: '',
      totalPrice: '',
    },
  ];
}

export function usePortfolioData({
  tokenAddress,
  networkId,
  accountAddress,
  accountId,
  tokenDetail,
  xpub,
  isStock = false,
}: IUsePortfolioDataProps) {
  // The scope whose last request failed, so its first load stops showing a
  // skeleton. Cleared by the next successful request.
  const [failedScopeKey, setFailedScopeKey] = useState<string | undefined>();
  const isXmr = isXmrSwapNetwork(networkId);
  const localAccountId = isXmr && !platformEnv.isWeb ? accountId : undefined;
  const scopeKey = `${networkId}:${tokenAddress}:${accountAddress ?? ''}:${localAccountId ?? ''}`;
  // Only the request for the selected scope may update the failed state, so
  // an older one settling late cannot clear or replace it.
  const latestScopeKeyRef = useRef(scopeKey);
  latestScopeKeyRef.current = scopeKey;
  const {
    result: portfolioResult,
    isLoading: isRefreshing,
    run: fetchPortfolio,
  } = usePromiseResult<IScopedPortfolioData>(
    async () => {
      const scope = { networkId, tokenAddress, accountAddress, localAccountId };
      if (!accountAddress || (isXmr && (!localAccountId || tokenAddress))) {
        return { list: [], ...scope };
      }

      try {
        const result = localAccountId
          ? {
              list: await getLocalXmrPositions({
                accountId: localAccountId,
                accountAddress,
                networkId,
              }),
            }
          : await backgroundApiProxy.serviceMarketV2.fetchMarketAccountPortfolio(
              {
                tokenAddress,
                networkId,
                accountAddress,
                xpub,
                // Keep the last scoped balance when a request fails.
                throwOnError: true,
              },
            );
        if (latestScopeKeyRef.current === scopeKey) {
          setFailedScopeKey(undefined);
        }
        return { ...result, ...scope };
      } catch (error) {
        if (latestScopeKeyRef.current === scopeKey) {
          setFailedScopeKey(scopeKey);
        }
        throw error;
      }
    },
    [
      tokenAddress,
      networkId,
      accountAddress,
      xpub,
      localAccountId,
      isXmr,
      scopeKey,
    ],
    {
      watchLoading: true,
      // A failed poll keeps the last good rows and is not rethrown, since the
      // polling and revalidation runs have no one to catch it.
      keepResultIfError: true,
      runImmediatelyOnPollingIntervalChange: true,
      pollingInterval:
        accountAddress && (!isXmr || localAccountId)
          ? timerUtils.getTimeDurationMs({ seconds: 5 })
          : undefined,
    },
  );

  // A result left from another token or another account is not this one's:
  // its rows are never shown here.
  const isCurrentPortfolioScope =
    equalTokenNoCaseSensitive({
      token1: portfolioResult
        ? {
            networkId: portfolioResult.networkId,
            contractAddress: portfolioResult.tokenAddress,
          }
        : undefined,
      token2: { networkId, contractAddress: tokenAddress },
    }) &&
    portfolioResult?.accountAddress === accountAddress &&
    portfolioResult?.localAccountId === localAccountId;

  const onRefresh = useCallback(async () => {
    await fetchPortfolio();
  }, [fetchPortfolio]);

  // The first result for this token and account is not back yet. The
  // position list shows a skeleton then instead of a brief "No data".
  const isFailedScope = failedScopeKey === scopeKey;
  const isPortfolioPending = !isCurrentPortfolioScope && !isFailedScope;
  // No result for this token and account yet, and the last request failed, so
  // whether there is a position is unknown.
  const isPortfolioFailed = !isCurrentPortfolioScope && isFailedScope;

  const usdPrice =
    isXmr &&
    tokenDetail?.networkId === networkId &&
    tokenDetail.address === tokenAddress
      ? tokenDetail.price
      : undefined;
  const portfolioData = useMemo(() => {
    const items = isCurrentPortfolioScope ? portfolioResult?.list || [] : [];
    if (usdPrice && hasTradePositionBalance(usdPrice)) {
      const price = new BigNumber(usdPrice);
      return items.map((item) => ({
        ...item,
        tokenPrice: price.toFixed(),
        totalPrice: price.times(item.amount).toFixed(),
      }));
    }
    return isStock
      ? items.filter((item) => hasTradePositionBalance(item.amount))
      : items;
  }, [isCurrentPortfolioScope, isStock, portfolioResult, usdPrice]);

  return {
    portfolioData,
    isPortfolioPending,
    isPortfolioFailed,
    fetchPortfolio,
    isRefreshing,
    onRefresh,
  };
}
